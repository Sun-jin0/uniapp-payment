import { defineConfig } from 'vite'
import uni from '@dcloudio/vite-plugin-uni'
// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    uni(),
  ],
  define: {
    __VERSION__: JSON.stringify('0.16.9'),
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
		      '/api': {
		        target: 'https://yizhansa.cn',
		        changeOrigin: true,
		        secure: true
		      },
		      '/latex': {
		        target: 'https://yizhansa.cn',
		        changeOrigin: true,
		        secure: true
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