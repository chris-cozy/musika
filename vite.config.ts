import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  plugins: [react()],
  build: { target: ['es2021', 'safari15'] },
  clearScreen: false,
  server: { watch: { ignored: ['**/src-tauri/**'] } },
})
