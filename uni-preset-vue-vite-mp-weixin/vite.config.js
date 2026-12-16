import { defineConfig } from 'vite'
import uni from '@dcloudio/vite-plugin-uni'
import fs from 'fs'
import path from 'path'

// ===== A/B 版本配置 =====
// A = 商业版（域名 yizhansa.cn，数据库 8.130.86.245，小程序 appid wxde55ff9eaac37a35）
// B = 个人版（域名 yizhancs.cn，数据库 139.199.9.132，小程序 appid wx889475050663f9f8）
const EDITIONS = {
  a: {
    label: '商业版',
    appid: 'wxde55ff9eaac37a35',
    apiBase: 'https://yizhansa.cn/api',
    requestDomain: 'https://yizhansa.cn',
    ossDomain: 'https://oss.yizhansa.cn',
  },
  b: {
    label: '个人版',
    appid: 'wx889475050663f9f8',
    apiBase: 'https://yizhancs.cn/api',
    requestDomain: 'https://yizhancs.cn',
    ossDomain: 'https://oss.yizhancs.cn',
  },
}

// 当前构建版本（默认 B 个人版）
const EDITION = process.env.EDITION || 'b'
const EDITION_CONFIG = EDITIONS[EDITION] || EDITIONS.b

// ===== 动态修改 manifest.json 的 appid 与域名白名单 =====
const manifestPath = path.resolve(process.cwd(), 'src/manifest.json')
let Manifest = fs.readFileSync(manifestPath, { encoding: 'utf-8' })

function replaceManifest(pathStr, value) {
  const arr = pathStr.split('.')
  const len = arr.length
  const lastItem = arr[len - 1]
  let i = 0
  const ManifestArr = Manifest.split(/\n/)
  for (let index = 0; index < ManifestArr.length; index++) {
    const item = ManifestArr[index]
    if (new RegExp(`"${arr[i]}"`).test(item)) ++i
    if (i === len) {
      const hasComma = /,/.test(item)
      ManifestArr[index] = item.replace(
        new RegExp(`"${lastItem}"[\\s\\S]*:[\\s\\S]*`),
        `"${lastItem}": ${value}${hasComma ? ',' : ''}`
      )
      break
    }
  }
  Manifest = ManifestArr.join('\n')
}

replaceManifest('mp-weixin.appid', `"${EDITION_CONFIG.appid}"`)
replaceManifest('mp-weixin.requestDomain', JSON.stringify([EDITION_CONFIG.requestDomain]))
replaceManifest('mp-weixin.downloadFileDomain', JSON.stringify([EDITION_CONFIG.ossDomain, 'https://s3.hi168.com', EDITION_CONFIG.requestDomain]))
replaceManifest('mp-weixin.uploadFileDomain', JSON.stringify([EDITION_CONFIG.ossDomain, 'https://s3.hi168.com', EDITION_CONFIG.requestDomain]))
fs.writeFileSync(manifestPath, Manifest, { flag: 'w' })

console.log(`[构建版本] ${EDITION_CONFIG.label} (${EDITION}) | appid=${EDITION_CONFIG.appid} | 域名=${EDITION_CONFIG.requestDomain}`)

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    uni(),
  ],
  define: {
    __VERSION__: JSON.stringify('0.16.9'),
    __API_BASE__: JSON.stringify(EDITION_CONFIG.apiBase),
    __EDITION__: JSON.stringify(EDITION),
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
			      '/api': {
					        target: 'http://localhost:3000',
					        changeOrigin: true
				      },
				      '/latex': {
					        target: 'http://localhost:3000',
					        changeOrigin: true
				      }
			    }
  },
  css: {
    preprocessorOptions: {
      scss: {
        api: 'modern-compiler',
        silenceDeprecations: ['legacy-js-api']
      }
    }
  },
  // 构建时代码混淆配置
  build: {
    // 生产环境移除 console 和 debugger
    minify: 'terser',
    terserOptions: {
      compress: {
        // 移除 console.log（保留 console.error 和 console.warn）
        drop_console: ['log'],
        drop_debugger: true,
        // 移除无用的代码
        dead_code: true,
        // 合并连续变量声明
        join_vars: true,
        // 优化常量
        reduce_vars: true,
        // 折叠无用代码块
        collapse_vars: true,
        // 内联函数
        inline: 2,
        // 优化表达式
        evaluate: true,
        // 移除未引用的函数和变量
        unused: true,
        // 重写属性访问为点表示法
        properties: true,
        // 连续语句合并
        sequences: true,
        // 替换简单条件表达式
        conditionals: true,
        // 比较优化
        comparisons: true,
        // 循环优化
        loops: true,
        // 如果返回值不使用则不保留
        side_effects: true,
      },
      mangle: {
        // 混淆顶级作用域的变量名
        toplevel: true,
        // 保留特定的标识符（防止关键API被混淆）
        reserved: [
          'uni', 'wx', 'require', 'exports', 'module',
          'crypto', 'fetch', 'Promise', 'JSON',
          'getLayer1Key', 'getLayer2Key', 'getHmacKey',
        ],
        // 属性名混淆（谨慎使用，可能破坏属性访问）
        properties: false,
      },
      format: {
        // 移除注释
        comments: false,
        // 美化输出（生产环境关闭）
        beautify: false,
      },
    },
    // 禁止生成 sourcemap（防止源码泄露）
    sourcemap: false,
    // 代码分割
    rollupOptions: {
      output: {
        // 代码分割配置
        manualChunks: undefined,
        // 文件名混淆
        chunkFileNames: 'assets/js/[hash].js',
        entryFileNames: 'assets/js/[hash].js',
        assetFileNames: 'assets/[ext]/[hash].[ext]',
      },
    },
  },
})