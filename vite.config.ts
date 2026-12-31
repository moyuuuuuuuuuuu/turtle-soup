import process from 'node:process'
import Uni from '@uni-helper/plugin-uni'
import { isMpWeixin } from '@uni-helper/uni-env'
import UniHelperComponents from '@uni-helper/vite-plugin-uni-components'
import UniHelperLayouts from '@uni-helper/vite-plugin-uni-layouts'
import UniHelperManifest from '@uni-helper/vite-plugin-uni-manifest'
import UniHelperPages from '@uni-helper/vite-plugin-uni-pages'
import Optimization from '@uni-ku/bundle-optimizer'
import UniKuRoot from '@uni-ku/root'
import { UniEchartsResolver } from 'uni-echarts/resolver'
import { UniEcharts } from 'uni-echarts/vite'
import UnoCSS from 'unocss/vite'
import AutoImport from 'unplugin-auto-import/vite'
import { defineConfig } from 'vite'
import { WotResolver } from './src/resolver'
// https://vitejs.dev/config/
export default defineConfig({
  base: process.env.UNI_PLATFORM === 'h5' ? '/' : './',
  // uni-app 默认 publicDir 为 __static__；显式使用 public，便于放置 robots.txt 等站点根文件
  publicDir: 'public',
  server: {
    port: 5239,
    proxy: {
      // H5 开发同源转发，规避浏览器 CORS（线上后端未放行 localhost）
      '/api': {
        target: 'https://turtle-soup.moyuu.ink',
        changeOrigin: true,
        secure: true,
      },
      '/ws': {
        target: 'wss://turtle-soup.moyuu.ink',
        ws: true,
        changeOrigin: true,
      },
    },
  },
  optimizeDeps: {
    exclude: ['@wot-ui/ui', 'uni-echarts'],
  },
  plugins: [
    // https://github.com/uni-helper/vite-plugin-uni-manifest
    UniHelperManifest(),
    // https://github.com/uni-helper/vite-plugin-uni-pages
    UniHelperPages({
      dts: 'src/uni-pages.d.ts',
      // Starter demo subpackages are intentionally excluded from product builds.
      // subAsyncEcharts imports components from subEcharts, which is illegal in
      // Douyin mini programs and none of these demo pages are user-facing.
      subPackages: [],
      /**
       * 排除的页面，相对于 dir 和 subPackages
       * @default []
       */
      exclude: [
        '**/components/**/*.*',
        'about/**/*.*',
        'subPages/**/*.*',
        'subEcharts/**/*.*',
        'subAsyncEcharts/**/*.*',
        ...(process.env.UNI_PLATFORM && process.env.UNI_PLATFORM !== 'h5' ? ['donate/**/*.*'] : []),
      ],
    }),
    // https://github.com/uni-helper/vite-plugin-uni-layouts
    UniHelperLayouts(),
    // https://github.com/uni-helper/vite-plugin-uni-components
    UniHelperComponents({
      resolvers: [WotResolver(), UniEchartsResolver()],
      dts: 'src/components.d.ts',
      dirs: ['src/components', 'src/business'],
      directoryAsNamespace: true,
    }),
    // https://github.com/uni-ku/root
    UniKuRoot(),
    // https://uni-echarts.xiaohe.ink
    // Only the starter chart examples need ECharts injection. Keep the product
    // pages on uni-app's own SFC compiler.
    UniEcharts({ include: './src/subEcharts/**/*.vue' }),
    // https://uni-helper.cn/plugin-uni
    Uni(),
    // https://github.com/uni-ku/bundle-optimizer
    Optimization({
      enable: isMpWeixin,
      logger: false,
    }),
    // https://github.com/antfu/unplugin-auto-import
    AutoImport({
      imports: ['vue', '@vueuse/core', 'pinia', 'uni-app', {
        from: '@wot-ui/router',
        imports: ['createRouter', 'useRouter', 'useRoute'],
      }, {
        from: '@wot-ui/ui',
        imports: ['useToast', 'useDialog', 'useNotify', 'CommonUtil'],
      }, {
        from: 'alova/client',
        imports: ['usePagination', 'useRequest'],
      }],
      dts: 'src/auto-imports.d.ts',
      dirs: ['src/composables', 'src/store', 'src/utils', 'src/api'],
      vueTemplate: true,
    }),
    // https://github.com/antfu/unocss
    // see unocss.config.ts for config
    UnoCSS(),
  ],
  css: {
    preprocessorOptions: {
      scss: {
        api: 'modern-compiler',
        silenceDeprecations: ['legacy-js-api'],
      },
    },
  },
})
