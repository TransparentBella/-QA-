import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const backendUrl = process.env.QA_BACKEND_URL ?? 'http://localhost:8899'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': backendUrl,
      '/media': backendUrl,
    },
  },
})
