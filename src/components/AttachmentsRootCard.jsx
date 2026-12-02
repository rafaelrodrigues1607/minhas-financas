import React, { useEffect, useState } from 'react'
import { T, makeS, isNew } from '../lib/theme.js'
import { attachmentRoot, setAttachmentRoot, moveAllAttachments, pickDriveFolder } from '../lib/attachments.js'

// Configurações → Pasta dos comprovantes no Google Drive (usado no clássico e no visual novo).
// A pasta é guardada pelo ID: pode ser movida ou renomeada no Drive sem quebrar os comprovantes.
export default function AttachmentsRootCard() {
  const s = makeS()
  const novo = isNew()
  const [cfg, setCfg] = useState(null)        // { configured, connected, picker, root }
  const [mode, setMode] = useState(null)      // null | 'create'
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const [ask, setAsk] = useState(null)        // depois de trocar: { uploads } → perguntar se leva os enviados
  const [prog, setProg] = useState(null)      // { done, total }

  const load = () => attachmentRoot().then(setCfg).catch(e => setCfg({ error: e.message }))
  useEffect(() => { load() }, [])

  const title = novo ? { fontSize: 13, fontWeight: 600, color: T.muted, marginBottom: 10 } : { fontSize: 11, color: T.muted2, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 12 }
  const btn2 = novo ? { background: T.bg, color: T.text, border: 'none', borderRadius: 12, padding: '10px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' } : s.btnS
  const btn1 = novo ? { background: T.brand, color: '#fff', border: 'none', borderRadius: 12, height: 40, padding: '0 16px', fontSize: 13.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' } : s.btnP
  const hint = { fontSize: 11.5, color: T.muted, marginTop: 8, lineHeight: 1.45 }

  const apply = async body => {
    setBusy(true); setMsg(null)
    try {
      const r = await setAttachmentRoot(body)
      setCfg(c => ({ ...c, root: r.root })); setMode(null); setName('')
      if (r.uploads > 0) setAsk({ uploads: r.uploads }); else setMsg({ text: 'Pasta raiz definida.' })
    } catch (e) { setMsg({ err: true, text: e.message }) }
    setBusy(false)
  }
  const pick = async () => {
    setMsg(null)
    try { const f = await pickDriveFolder(); if (f) await apply({ folder_id: f.id }) } catch (e) { setMsg({ err: true, text: e.message }) }
  }
  const moveAll = async () => {
    setAsk(null); setBusy(true); setProg({ done: 0, total: 0 })
    try {
      const r = await moveAllAttachments((done, total) => setProg({ done, total }))
      setMsg({ text: `Pronto: ${r.moved} comprovante(s) organizados em Transações › Comprovantes › ano › mês › tipo.${r.missing ? ` ${r.missing} não foram encontrados no Drive (apagados?).` : ''}` })
    } catch (e) { setMsg({ err: true, text: 'Parou no meio: ' + e.message + ' Pode tentar de novo; o que já foi levado não é repetido.' }) }
    setProg(null); setBusy(false)
  }

  if (!cfg) return null
  if (cfg.error || !cfg.configured || !cfg.connected) return (
    <div style={s.card}>
      <div style={title}>Pasta dos comprovantes</div>
      <div style={{ fontSize: 13, color: T.muted }}>{cfg.error ? 'Não consegui ver a pasta agora: ' + cfg.error : 'Conecte o Google Drive (no Backup) para escolher a pasta dos comprovantes.'}</div>
    </div>
  )

  return (
    <div style={s.card}>
      <div style={title}>Pasta dos comprovantes</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', borderRadius: 12, background: T.bg }}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={novo ? T.brand : T.green} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{cfg.root?.name || 'FinançasPro Comprovantes'}</div>
          <div style={{ fontSize: 11.5, color: T.muted }}>{cfg.root ? 'Pasta raiz · dentro dela: Transações › Comprovantes, Cartões › faturas em PDF e Patrimônio › Bens' : 'Será criada no primeiro comprovante enviado'}</div>
          {cfg.root?.link && <a href={cfg.root.link} target="_blank" rel="noreferrer" style={{ display: 'inline-block', marginTop: 4, fontSize: 12.5, fontWeight: 600, color: novo ? T.brand : T.green, textDecoration: 'none' }}>Abrir no Drive ↗</a>}
        </div>
      </div>
      <div style={hint}>Os comprovantes ficam ligados às transações pelo arquivo, não pelo caminho: você pode mover ou renomear esta pasta (e as de dentro dela) no Drive que nada se perde. Só apagar o arquivo quebra o vínculo.</div>

      {ask ? (
        <div style={{ marginTop: 12, padding: 12, borderRadius: 12, border: `1px solid ${T.border}` }}>
          <div style={{ fontSize: 13.5, color: T.text, fontWeight: 600 }}>Levar os comprovantes já enviados para a nova pasta?</div>
          <div style={{ fontSize: 12, color: T.muted, marginTop: 4, lineHeight: 1.45 }}>{ask.uploads} arquivo(s) enviados pelo app serão organizados em Transações › Comprovantes › ano › mês › tipo dentro dela. Os que você ligou direto do Drive ficam onde estão. Se não levar, eles continuam funcionando onde estão.</div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            <button onClick={moveAll} style={btn1}>Levar para a nova pasta</button>
            <button onClick={() => { setAsk(null); setMsg({ text: 'Pasta raiz definida. Os novos comprovantes vão para ela.' }) }} style={btn2}>Deixar onde estão</button>
          </div>
        </div>
      ) : prog ? (
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 12.5, color: T.muted, marginBottom: 6 }}>Organizando… {prog.done}{prog.total ? ` de ${prog.total}` : ''}</div>
          <div style={{ height: 6, borderRadius: 3, background: T.bg, overflow: 'hidden' }}><div style={{ height: '100%', width: `${prog.total ? Math.round(prog.done / prog.total * 100) : 5}%`, background: novo ? T.brand : T.green, transition: 'width .3s' }} /></div>
        </div>
      ) : mode === 'create' ? (
        <div style={{ marginTop: 12 }}>
          <label style={s.label}>Nome da nova pasta (criada no seu Drive; depois pode mover para onde quiser)</label>
          <input style={s.input} value={name} maxLength={100} placeholder="Comprovantes" onChange={e => setName(e.target.value)} />
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button onClick={() => apply({ name })} disabled={busy || !name.trim()} style={{ ...btn1, opacity: busy || !name.trim() ? 0.6 : 1 }}>{busy ? 'Criando…' : 'Criar e usar'}</button>
            <button onClick={() => setMode(null)} style={btn2}>Cancelar</button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
          {cfg.picker && <button onClick={pick} disabled={busy} style={btn2}>Escolher pasta do Drive</button>}
          <button onClick={() => setMode('create')} disabled={busy} style={btn2}>Criar pasta nova</button>
          {/* visual novo: leva os comprovantes enviados pelo app para Transações › Comprovantes › ano › mês › tipo */}
          {novo && cfg.root && <button onClick={() => { if (confirm('Organizar os comprovantes enviados pelo app em Transações › Comprovantes › ano › mês › tipo? Os arquivos só mudam de pasta (não são copiados nem renomeados). Os que você ligou direto do Drive ficam onde estão.')) moveAll() }} disabled={busy} style={btn2}>Organizar comprovantes na nova estrutura</button>}
        </div>
      )}
      {!cfg.picker && !ask && !prog && mode !== 'create' && <div style={hint}>Para escolher uma pasta que já existe no Drive, use o app pelo navegador.</div>}
      {msg && <div style={{ fontSize: 12.5, color: msg.err ? T.red : T.green, marginTop: 10 }}>{msg.text}</div>}
    </div>
  )
}
