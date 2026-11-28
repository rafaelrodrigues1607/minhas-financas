export const DARK = {
  bg: '#0f1117', surface: '#181c27', surface2: '#1e2335', border: '#272d42',
  green: '#3ecf8e', red: '#f87171', yellow: '#fbbf24', blue: '#60a5fa',
  text: '#e2e8f0', muted: '#64748b', muted2: '#94a3b8'
}

export const LIGHT = {
  bg: '#f1f5f9', surface: '#ffffff', surface2: '#f8fafc', border: '#e2e8f0',
  green: '#10b981', red: '#ef4444', yellow: '#f59e0b', blue: '#3b82f6',
  text: '#0f172a', muted: '#64748b', muted2: '#475569'
}

// Visual novo (botão Clássico/Novo): mesmas funções, outra pele. O clássico continua igual.
export const NEW_DARK = {
  bg: '#0b0f17', surface: '#141a24', surface2: '#1a2130', border: '#1f2733',
  green: '#34d399', red: '#f87171', yellow: '#fbbf24', blue: '#60a5fa',
  text: '#e5e7eb', muted: '#8b95a7', muted2: '#a3acbd'
}
export const NEW_LIGHT = {
  bg: '#f6f7f9', surface: '#ffffff', surface2: '#f6f7f9', border: '#eef0f3',
  green: '#059669', red: '#dc2626', yellow: '#b45309', blue: '#2563eb',
  text: '#0f172a', muted: '#64748b', muted2: '#475569'
}

// T is a mutable global theme object — mutated in-place so all components
// reading T at render time get the current theme without needing props.
export const T = { ...DARK, brand: DARK.green }
// UI.mode: 'classic' (visual de sempre) | 'new' (visual novo)
export const UI = { mode: 'classic' }
export const isNew = () => UI.mode === 'new'

export function applyTheme(name, mode = UI.mode) {
  UI.mode = mode === 'new' ? 'new' : 'classic'
  const base = UI.mode === 'new' ? (name === 'dark' ? NEW_DARK : NEW_LIGHT) : (name === 'dark' ? DARK : LIGHT)
  Object.assign(T, base, { brand: UI.mode === 'new' ? (name === 'dark' ? '#2dd4bf' : '#0f766e') : base.green })
}

export function makeS() {
  if (UI.mode === 'new') {
    const shadow = T.bg === NEW_DARK.bg ? 'none' : '0 1px 2px rgba(16,24,40,.04), 0 1px 3px rgba(16,24,40,.06)'
    return {
      page: { minHeight: '100vh', background: T.bg, fontFamily: "Inter, system-ui, sans-serif", color: T.text },
      card: { background: T.surface, border: T.bg === NEW_DARK.bg ? `1px solid ${T.border}` : 'none', borderRadius: 18, padding: 20, boxShadow: shadow },
      input: { width: '100%', background: T.surface2, border: `1px solid ${T.border}`, borderRadius: 12, padding: '11px 12px', color: T.text, fontSize: 14, fontFamily: 'inherit', outline: 'none' },
      label: { fontSize: 12, color: T.muted, fontWeight: 500, marginBottom: 6, display: 'block' },
      btnP: { background: T.brand, color: '#fff', fontWeight: 600, fontSize: 14, padding: '10px 18px', borderRadius: 12, border: 'none', cursor: 'pointer', fontFamily: 'inherit' },
      btnS: { background: T.surface, color: T.text, fontWeight: 500, fontSize: 13, padding: '10px 16px', borderRadius: 12, border: `1px solid ${T.border}`, cursor: 'pointer', fontFamily: 'inherit', boxShadow: shadow },
      mono: { fontFamily: 'inherit', fontVariantNumeric: 'tabular-nums', fontWeight: 600, letterSpacing: '-0.01em' },
      shadow,
    }
  }
  return {
    page: { minHeight: '100vh', background: T.bg, fontFamily: 'system-ui,sans-serif', color: T.text },
    card: { background: T.surface, border: `1px solid ${T.border}`, borderRadius: 12, padding: 20 },
    input: { width: '100%', background: T.surface2, border: `1px solid ${T.border}`, borderRadius: 8, padding: '10px 12px', color: T.text, fontSize: 13, fontFamily: 'inherit', outline: 'none' },
    label: { fontSize: 11, color: T.muted, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6, display: 'block' },
    btnP: { background: T.green, color: T.bg, fontWeight: 700, fontSize: 13, padding: '10px 20px', borderRadius: 8, border: 'none', cursor: 'pointer', fontFamily: 'inherit' },
    btnS: { background: 'transparent', color: T.muted2, fontWeight: 500, fontSize: 13, padding: '10px 20px', borderRadius: 8, border: `1px solid ${T.border}`, cursor: 'pointer', fontFamily: 'inherit' },
    mono: { fontFamily: 'monospace' }
  }
}
