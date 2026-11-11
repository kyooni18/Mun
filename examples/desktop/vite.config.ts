import { defineConfig } from 'vite'
import { munPlugin } from '@mun-ui/vite'

export default defineConfig({
  plugins: [munPlugin()],
  base: './',
  clearScreen: false,
  server: { host: '127.0.0.1', port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  build: { target: 'safari16' },
})
