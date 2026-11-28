import React from 'react'

// Cores do selo quando o cartão não tem logo
export const CARD_COLORS = ['#1e293b', '#2563eb', '#7c3aed', '#db2777', '#ea580c', '#16a34a', '#0891b2', '#ca8a04']

// Iniciais do cartão: "Cartão C6 (Dia a Dia)" → "C6", "Caixa" → "CA", "Banco Inter" → "BI"
export function cardInitials(name) {
  const words = String(name || '').replace(/\(.*?\)/g, ' ').replace(/^\s*cart[aã]o\s+/i, '').trim().split(/\s+/).filter(Boolean)
  if (!words.length) return '?'
  if (/\d/.test(words[0]) && words[0].length <= 3) return words[0].toUpperCase()
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase()
}
const hashColor = s => CARD_COLORS[[...String(s || '')].reduce((a, c) => a + c.charCodeAt(0), 0) % CARD_COLORS.length]

// Logo do cartão (enviada em Cartões) ou um selo com as iniciais na cor escolhida
export default function CardBadge({ card, size = 24, style }) {
  const r = Math.round(size * 0.22)
  if (card?.logo) return <img src={card.logo} alt={card.name} width={size} height={size} style={{ width: size, height: size, borderRadius: r, objectFit: 'cover', flexShrink: 0, display: 'inline-block', verticalAlign: 'middle', ...style }} />
  return (
    <span aria-label={card?.name} style={{ width: size, height: size, borderRadius: r, background: card?.color || hashColor(card?.name), color: '#fff', fontSize: Math.round(size * 0.38), fontWeight: 800,
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, letterSpacing: 0.3, verticalAlign: 'middle', fontFamily: 'inherit', ...style }}>{cardInitials(card?.name)}</span>
  )
}

// Recorta a imagem em quadrado (centro) e reduz para 96x96; devolve um data URL leve
export function resizeLogo(file, size = 96) {
  return new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file)
    img.onload = () => {
      const side = Math.min(img.width, img.height), c = document.createElement('canvas')
      c.width = c.height = size
      const ctx = c.getContext('2d')
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size)
      URL.revokeObjectURL(url)
      const webp = c.toDataURL('image/webp', 0.9), png = c.toDataURL('image/png')
      resolve(webp.startsWith('data:image/webp') && webp.length < png.length ? webp : png)
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Não consegui abrir essa imagem.')) }
    img.src = url
  })
}
