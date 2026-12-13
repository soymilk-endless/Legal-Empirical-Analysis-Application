import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import packageInfo from './package.json'

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react()],
  server: { host: '127.0.0.1', port: 1420, strictPort: true },
  optimizeDeps: { include: ['fflate', 'pdfjs-dist/legacy/build/pdf.mjs', 'read-excel-file'] },
  build: { rollupOptions: { output: {
    inlineDynamicImports: mode === 'standalone',
    entryFileNames: 'assets/[name].js', chunkFileNames: 'assets/[name].js', assetFileNames: 'assets/[name][extname]',
  } } },
  define: {
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
    __APP_VERSION__: JSON.stringify(process.env.WORKBENCH_VERSION || packageInfo.version),
  },
}))
