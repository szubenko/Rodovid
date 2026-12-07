import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { staticDataPlugin } from './scripts/static-data-plugin.ts'
import { pdfAssetsPlugin } from './scripts/pdf-assets-plugin.ts'

export default defineConfig({
  plugins: [react(), staticDataPlugin(), pdfAssetsPlugin()],
  // Only declared, validated files are emitted by staticDataPlugin.
  publicDir: false,
  build: {
    assetsDir: 'app-assets',
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    watch: { ignored: ['**/tmp/**', '**/test-results/**', '**/playwright-report/**'] },
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    strictPort: true,
  },
})
