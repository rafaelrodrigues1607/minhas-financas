import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import path from 'node:path'

// Configurações → Planos gratuitos: quantas funções de servidor (api/, sem _lib) e agendamentos (vercel.json) esta versão tem
const countFns = dir => fs.readdirSync(dir, { withFileTypes: true }).reduce((n, e) => e.isDirectory() ? (e.name.startsWith('_') ? n : n + countFns(path.join(dir, e.name))) : n + (/\.(js|ts)$/.test(e.name) && !e.name.startsWith('_') ? 1 : 0), 0)
const apiFunctions = (() => { try { return countFns('api') } catch { return null } })()
const crons = (() => { try { return JSON.parse(fs.readFileSync('vercel.json', 'utf8')).crons || [] } catch { return [] } })()

export default defineConfig({
  plugins: [react()],
  // data e hora em que esta versão foi gerada (aparece em Configurações → Sobre o app)
  define: { __BUILD_TIME__: JSON.stringify(new Date().toISOString()), __API_FUNCTIONS__: JSON.stringify(apiFunctions), __CRONS__: JSON.stringify(crons) },
  build: {
    outDir: 'www',
    emptyOutDir: true,
  },
})
