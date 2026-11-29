import { useEffect, useRef } from 'react'

// Botão "voltar" do celular (PWA e APK): cada tela visitada e cada janela aberta (menu, modal, fatura,
// busca) vira uma entrada no histórico do navegador. Voltar fecha a janela de cima ou volta para a tela anterior.
const stack = []        // janelas abertas, a de cima por último
let ignore = 0          // voltas que nós mesmos disparamos (ao fechar uma janela pelo X)
let screenHandler = null

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', e => {
    if (ignore > 0) { ignore--; return }
    const top = stack.pop()
    if (top) { top.viaBack = true; top.close(); return }
    screenHandler?.(e.state)
  })
}

// App: o que fazer quando voltar chega numa entrada de tela
export function onScreenBack(fn) { screenHandler = fn }

// App: ao navegar para outra tela. Com janela aberta (ex.: menu), reaproveita a entrada dela.
export function pushScreen(state) {
  if (stack.length) {
    stack.forEach(e => { e.silent = true })
    stack.length = 0
    history.replaceState(state, '')
  } else history.pushState(state, '')
}

// Componentes: enquanto `open`, o voltar do celular chama onClose em vez de sair da tela
export function useBackClose(open, onClose) {
  const ref = useRef(onClose)
  ref.current = onClose
  useEffect(() => {
    if (!open) return
    const entry = { close: () => ref.current?.(), viaBack: false, silent: false }
    stack.push(entry)
    history.pushState({ ...(history.state || {}), overlay: true }, '')
    return () => {
      const i = stack.indexOf(entry)
      if (i >= 0) stack.splice(i, 1)
      if (!entry.viaBack && !entry.silent) { ignore++; history.back() }
    }
  }, [open])
}
