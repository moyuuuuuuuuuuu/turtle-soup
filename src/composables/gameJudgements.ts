import type { GameSnapshot } from '@/types/game'
import { GameSocketError } from '@/utils/serviceError'

type Kind = 'question' | 'guess'
interface Status {
  state: 'missing' | 'processing' | 'completed' | 'failed'
  snapshot?: GameSnapshot
  code?: string
}
interface Transport {
  connect: () => Promise<void>
  request: <T>(event: string, payload: Record<string, unknown>, id: string, timeout: number) => Promise<T>
  release: (id: string) => void
  nextId: () => string
}
interface Ticket {
  id: string
  kind: Kind
  text: string
  expires: number
}

// Keep uncertain requests in memory only. On manual retry check the previous
// operation first. A transport error must never replay a paid command.
export function createJudgements() {
  const uncertain = new Map<string, Ticket>()
  const active = new Map<string, { cancel: () => void }>()
  const recovering = ref<string[]>([])

  function reset() {
    active.forEach(job => job.cancel())
    uncertain.clear()
  }

  function run(io: Transport, gameId: string, kind: Kind, text: string): Promise<GameSnapshot> {
    if (active.has(gameId))
      return Promise.reject(new GameSocketError('system.busy'))
    for (const [key, ticket] of uncertain) {
      if (ticket.expires <= Date.now())
        uncertain.delete(key)
    }
    const previous = uncertain.get(gameId)
    const lookupOnly = previous?.kind === kind && previous.text === text
    const ticket = lookupOnly ? previous : { kind, text, id: io.nextId(), expires: Date.now() + 300_000 }
    return new Promise<GameSnapshot>((resolve, reject) => {
      let done = false
      let poll: ReturnType<typeof setTimeout> | undefined
      let queryId = ''
      let misses = 0
      let sent = lookupOnly
      const deadline = setTimeout(() => fail(new GameSocketError('ai.workflow_timeout'), sent), 90_000)
      active.set(gameId, { cancel: () => fail(new Error('websocket.disconnected')) })

      function finish() {
        done = true
        clearTimeout(deadline)
        if (poll)
          clearTimeout(poll)
        active.delete(gameId)
        recovering.value = recovering.value.filter(id => id !== gameId)
        io.release(ticket.id)
        if (queryId)
          io.release(queryId)
      }

      function fail(error: unknown, retain = false) {
        if (done)
          return
        if (retain)
          uncertain.set(gameId, ticket)
        else if (uncertain.get(gameId) === ticket)
          uncertain.delete(gameId)
        finish()
        reject(error)
      }

      function complete(snapshot?: GameSnapshot) {
        if (done)
          return
        if (!snapshot || snapshot.id !== gameId) {
          fail(new GameSocketError('ai.invalid_response'), true)
          return
        }
        uncertain.delete(gameId)
        finish()
        resolve(snapshot)
      }

      function schedule(ms: number) {
        if (!done && !poll && !queryId)
          poll = setTimeout(check, ms)
      }

      async function check() {
        poll = undefined
        if (done)
          return
        if (!recovering.value.includes(gameId))
          recovering.value = [...recovering.value, gameId]
        queryId = io.nextId()
        try {
          await io.connect()
          if (done)
            return
          const status = await io.request<Status>('v1.game.request.status', {
            game_id: gameId,
            kind,
            target_request_id: ticket.id,
          }, queryId, 4000)
          if (done)
            return
          if (status.state === 'completed')
            return complete(status.snapshot)
          if (status.state === 'failed')
            return fail(new GameSocketError(status.code || 'ai.workflow_failed'))
          if (status.state === 'missing' && ++misses >= 2)
            return fail(new GameSocketError('ai.workflow_failed'))
        }
        catch (error) {
          if (error instanceof GameSocketError && error.code !== 'system.busy')
            return fail(error, true)
        }
        finally {
          queryId = ''
        }
        schedule(5000)
      }

      async function start() {
        if (lookupOnly)
          return check()
        try {
          await io.connect()
          if (done)
            return
          sent = true
          schedule(12_000)
          complete(await io.request<GameSnapshot>(`v1.game.${kind}`, { game_id: gameId, [kind]: text }, ticket.id, 90_000))
        }
        catch (error) {
          if (done)
            return
          if (!sent || error instanceof GameSocketError)
            return fail(error)
          // After a disconnect, reuse socket recovery and only read back the result.
          if (poll)
            clearTimeout(poll)
          poll = undefined
          schedule(1000)
        }
      }
      void start()
    })
  }

  return { run, reset, recovering }
}
