import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// A porta vem do ambiente da cópia (npm run up define BALCAO_WEB_PORT).
const port = Number(process.env.BALCAO_WEB_PORT) || 5173

export default defineConfig({
  plugins: [react()],
  server: {
    port,
    strictPort: true,
  },
})
