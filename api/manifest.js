import crypto from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

// Manifesto do PWA com o nome e a logo escolhidos em Configurações (user_profiles.app_name / app_logo).
//   /api/manifest?u=<id do usuário>          → manifest.json personalizado
//   /api/manifest?u=<id>&icon=1&v=<versão>   → a imagem da logo (o celular baixa ao instalar)
// O celular busca isso sem estar logado, então só devolve o nome e a logo — nada de dados financeiros.
const BASE = {
  description: 'Controle de finanças pessoais',
  start_url: '/',
  display: 'standalone',
  background_color: '#0f1117',
  theme_color: '#3ecf8e',
  orientation: 'portrait-primary',
}
const DEFAULT_NAME = 'FinançasPro'
const DEFAULT_ICONS = [
  { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: '/icons/icon.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
]
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function handler(req, res) {
  const u = String(req.query.u || '')
  let row = null
  if (UUID.test(u) && process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
    const { data } = await supabase.from('user_profiles').select('app_name, app_logo').eq('id', u).maybeSingle()
    row = data
  }
  const logo = row?.app_logo && /^data:image\/(png|jpeg|webp);base64,/.test(row.app_logo) ? row.app_logo : null

  if (req.query.icon) {
    if (!logo) { res.setHeader('Cache-Control', 'no-store'); return res.redirect(302, '/icons/icon.png') }
    const [, type, b64] = logo.match(/^data:(image\/[a-z]+);base64,(.*)$/)
    res.setHeader('Content-Type', type)
    res.setHeader('Cache-Control', 'public, max-age=86400') // a URL muda (v=) quando a logo muda
    return res.status(200).send(Buffer.from(b64, 'base64'))
  }

  const name = (row?.app_name || '').trim() || DEFAULT_NAME
  let icons = DEFAULT_ICONS
  if (logo) {
    const v = crypto.createHash('sha1').update(logo).digest('hex').slice(0, 10)
    const type = logo.slice(5, logo.indexOf(';'))
    const src = `/api/manifest?u=${u}&icon=1&v=${v}`
    icons = [
      { src, sizes: '512x512', type, purpose: 'any' },
      { src, sizes: '192x192', type, purpose: 'any' },
    ]
  }
  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8')
  res.setHeader('Cache-Control', 'public, max-age=300')
  res.status(200).send(JSON.stringify({ id: '/', name, short_name: name.slice(0, 12), ...BASE, icons }))
}
