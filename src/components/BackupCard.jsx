import React, { useEffect, useState, useCallback } from 'react'
import { T, makeS } from '../lib/theme.js'
import { backupConfigured, connectUrl, backupNow, disconnectDrive, loadBackupStatus, downloadMyData } from '../lib/backup.js'

const when = iso => iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'

// Configurações → Backup: Google Drive automático e cópia manual
export default function BackupCard({ user }) {
  const s = makeS()
  const [st, setSt] = useState({ loading: true })
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState(null)
  const [prog, setProg] = useState(null)   // { pct, label } durante o backup

  const load = useCallback(async () => {
    const [configured, r] = await Promise.all([backupConfigured(), loadBackupStatus(user.id)])
    setSt({ loading: false, configured, ...r })
  }, [user.id])
  useEffect(() => { load() }, [load])
  // ao voltar do Google para o app, atualiza a situação
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [load])

  const act = async (label, fn, ok) => {
    setBusy(label); setMsg(null)
    try { const r = await fn(); if (ok) setMsg({ ok: true, text: ok(r) }); await load() } catch (e) { setMsg({ ok: false, text: e.message }) }
    setBusy('')
  }
  const connect = () => act('connect', async () => { window.location.href = await connectUrl() })

  const b = st.status
  const connected = !!b?.connected
  const row = (label, value) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '7px 0', borderBottom: `1px solid ${T.border}`, fontSize: 13 }}>
      <span style={{ color: T.muted }}>{label}</span><span style={{ color: T.text, textAlign: 'right', overflowWrap: 'anywhere' }}>{value}</span>
    </div>
  )

  return (
    <div style={s.card}>
      <div style={{ fontSize: 11, color: T.muted2, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 10 }}>Backup dos dados</div>
      {st.loading ? <div style={{ fontSize: 12, color: T.muted }}>⏳ Carregando…</div> : (
        <>
          <div style={{ fontSize: 13, color: T.text, fontWeight: 600, marginBottom: 4 }}>☁️ Google Drive (automático, todo dia)</div>
          {!st.ready ? (
            <div style={{ fontSize: 12, color: T.yellow }}>Rode o script <b>supabase/2026-11-backup.sql</b> no Supabase para ativar.</div>
          ) : !st.configured ? (
            <div style={{ fontSize: 12, color: T.yellow }}>Falta configurar o acesso ao Google na Vercel (GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET).</div>
          ) : connected ? (
            <>
              {row('Conta', b.account_email || 'conectada')}
              {row('Último backup', b.last_backup_at ? `${when(b.last_backup_at)} ${b.last_status === 'ok' ? '✓' : ''}` : 'ainda não feito')}
              {b.last_status === 'erro' && <div style={{ fontSize: 12, color: T.red, padding: '6px 0' }}>⚠️ Último backup falhou: {b.last_error}</div>}
              {b.last_file_name && row('Arquivo', b.last_file_link ? <a href={b.last_file_link} target="_blank" rel="noreferrer" style={{ color: T.blue }}>{b.last_file_name}</a> : b.last_file_name)}
              <div style={{ fontSize: 11, color: T.muted, marginTop: 6 }}>Pasta "Backups", dentro da pasta raiz do app no Drive (Configurações): dados (.json) e estrutura do banco (.sql) · guarda os últimos 30 de cada.</div>
              <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                <button onClick={() => act('run', async () => { setProg({ pct: 2, label: 'Iniciando…' }); try { return await backupNow((pct, label) => setProg({ pct, label })) } finally { setTimeout(() => setProg(null), 600) } }, r => `Backup salvo: ${r.file} (${r.rows} registros)${r.schemaFile ? ' + estrutura do banco' : ''}.${r.schemaError ? ' ' + r.schemaError : ''}`)} disabled={!!busy} style={{ ...s.btnP, padding: '8px 14px', fontSize: 12 }}>{busy === 'run' ? 'Fazendo backup…' : '☁️ Fazer backup agora'}</button>
                <button onClick={() => { if (confirm('Desconectar o Google Drive? Os backups já salvos continuam no seu Drive.')) act('disc', disconnectDrive, () => 'Google Drive desconectado.') }} disabled={!!busy} style={{ ...s.btnS, padding: '8px 14px', fontSize: 12 }}>Desconectar</button>
              </div>
              {prog && (
                <div style={{ marginTop: 10 }} role="progressbar" aria-valuenow={prog.pct} aria-valuemin={0} aria-valuemax={100}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: T.muted2, marginBottom: 5 }}>
                    <span>{prog.label}</span><span style={{ ...s.mono }}>{prog.pct}%</span>
                  </div>
                  <div style={{ background: T.border, borderRadius: 4, height: 8, overflow: 'hidden' }}>
                    <div style={{ width: prog.pct + '%', background: T.green, height: '100%', borderRadius: 4, transition: 'width .4s ease' }} />
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              {b?.last_status === 'erro' && b.last_error && <div style={{ fontSize: 12, color: T.red, marginBottom: 6 }}>⚠️ {b.last_error}</div>}
              <div style={{ fontSize: 12, color: T.muted2 }}>Salva todos os seus dados numa pasta do seu Google Drive, todo dia, sozinho. O app só enxerga os arquivos que ele mesmo cria.</div>
              <button onClick={connect} disabled={!!busy} style={{ ...s.btnP, padding: '8px 14px', fontSize: 12, marginTop: 10 }}>{busy === 'connect' ? 'Abrindo o Google…' : 'Conectar Google Drive'}</button>
            </>
          )}
          <div style={{ borderTop: `1px solid ${T.border}`, marginTop: 14, paddingTop: 12 }}>
            <div style={{ fontSize: 13, color: T.text, fontWeight: 600, marginBottom: 4 }}>📥 Cópia manual</div>
            <div style={{ fontSize: 12, color: T.muted2 }}>Baixa um arquivo com todos os seus dados (lançamentos, cartões, faturas, recorrentes, investimentos e metas).</div>
            <button onClick={() => act('dl', () => downloadMyData(user), n => `Arquivo baixado (${n} registros).`)} disabled={!!busy} style={{ ...s.btnS, padding: '8px 14px', fontSize: 12, marginTop: 10 }}>{busy === 'dl' ? 'Preparando…' : '📥 Baixar meus dados'}</button>
          </div>
          {msg && <div style={{ fontSize: 12, color: msg.ok ? T.green : T.red, marginTop: 10 }}>{msg.ok ? '✅' : '⚠️'} {msg.text}</div>}
        </>
      )}
    </div>
  )
}
