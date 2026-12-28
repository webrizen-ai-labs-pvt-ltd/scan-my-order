import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { seo } from './seo-plugin.js'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), seo()],
  publicDir: '../../../packages/shared/public',
  resolve: {
    alias: {
      '@ui': path.resolve(__dirname, '../../../packages/ui')
    }
  },
  server: { port: 5174, host: true }
})
