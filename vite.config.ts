import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import packageInfo from './package.json'

export default defineConfig(({ mode }) => ({
  base: './',
  // Chromium treats file:// as an opaque origin and rejects module workers
  // backed by blob: URLs. Our own workers are self-contained IIFEs.
  worker: { format: 'iife' },
  plugins: [mode === 'standalone' && {
    name: 'offline-workers',
    enforce: 'pre',
    transform(code, id) {
      if (!/\/src\/.+\.tsx?$/u.test(id) || id.includes('/node_modules/')) return
      return code.replace(/(new Worker\(new URL\(['"][^'"]+\.worker\.ts['"],\s*import\.meta\.url\)),\s*\{\s*type:\s*['"]module['"]\s*\}/gu,'$1')
    },
  }, react()],
  server: { host: '127.0.0.1', port: 1420, strictPort: true },
  optimizeDeps: { include: ['fflate', 'pdfjs-dist/legacy/build/pdf.mjs', 'read-excel-file'] },
  build: { rollupOptions: { output: {
    inlineDynamicImports: mode === 'standalone',
  } } },
  define: {
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
    __APP_VERSION__: JSON.stringify(process.env.WORKBENCH_VERSION || packageInfo.version),
  },
}))
