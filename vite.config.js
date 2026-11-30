import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // data e hora em que esta versão foi gerada (aparece em Configurações → Sobre o app)
  define: { __BUILD_TIME__: JSON.stringify(new Date().toISOString()) },
  build: {
    outDir: 'www',
    emptyOutDir: true,
  },
})
