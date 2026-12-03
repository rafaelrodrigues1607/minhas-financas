import React, { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { T, makeS } from '../lib/theme.js'
import { loadBackupStatus } from '../lib/backup.js'

// Configurações → Plano gratuito do Supabase: cada risco, como é no plano gratuito e como o app está (backup, atividade e espaço calculados na hora)
const TABLES = ['transactions', 'card_invoice_items', 'notifications', 'invest_movements', 'invest_positions', 'monthly_periods', 'recurring_rules', 'categories', 'asset_values', 'transaction_attachments']
const DB_LIMIT_MB = 500
const KB_PER_ROW = 1   // estimativa generosa (linha + índices)

const daysAgo = iso => iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86400000) : null
const when = iso => { const d = daysAgo(iso); return d == null ? '' : d <= 0 ? 'hoje' : d === 1 ? 'ontem' : `há ${d} dias` }
// "30/11/2026 às 08:02 (hoje)"
const stamp = iso => { if (!iso) return ''; const d = new Date(iso); return `${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} (${when(iso)})` }
const size = b => b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(2).replace('.', ',')} GB` : b >= 1024 ** 2 ? `${(b / 1024 ** 2).toFixed(1).replace('.', ',')} MB` : `${Math.max(0, Math.round(b / 1024))} KB`
const EGRESS_LIMIT = 5 * 1024 ** 3, DB_LIMIT = DB_LIMIT_MB * 1024 ** 2, MAU_LIMIT = 50000

export default function SupabasePlanCard({ user }) {
  const s = makeS()
  const [st, setSt] = useState(null)
  useEffect(() => {
    let alive = true
    Promise.all([
      loadBackupStatus(user.id),
      supabase.rpc('app_usage'),
      supabase.from('notifications').select('created_at').eq('user_id', user.id).order('created_at', { ascending: false }).limit(1),
      ...TABLES.map(t => supabase.from(t).select('*', { count: 'exact', head: true }).eq('user_id', user.id)),
    ]).then(([bk, us, nt, ...counts]) => {
      if (!alive) return
      const rows = counts.reduce((a, r) => a + (r.error ? 0 : r.count || 0), 0)
      setSt({ backup: bk.status, lastNotif: nt.data?.[0]?.created_at || null, rows, usage: us.error ? null : us.data })
    }).catch(() => alive && setSt({ backup: null, lastNotif: null, rows: null }))
    return () => { alive = false }
  }, [user.id])

  const b = st?.backup
  const backupDays = daysAgo(b?.last_backup_at)
  const backupOk = b?.last_backup_at && backupDays <= 2 && b.last_status !== 'erro'
  // o envio diário das 8h toca o banco todo dia; o sinal mais recente é o backup ou o último aviso gravado
  const u = st?.usage   // números reais do projeto (SQL 2026-12-uso-supabase.sql); sem ele, estimativas
  const lastActivity = u?.last_cron_at || [b?.last_backup_at, st?.lastNotif].filter(Boolean).sort().pop() || null
  const actDays = daysAgo(lastActivity)
  const mb = st?.rows != null ? Math.max(1, Math.round(st.rows * KB_PER_ROW / 1024)) : null
  const pct = mb != null ? Math.min(100, mb / DB_LIMIT_MB * 100) : 0

  const OK = { color: T.green, icon: '✅' }, WARN = { color: '#b45309', icon: '⚠️' }, BAD = { color: T.red, icon: '❌' }
  const items = [
    {
      risk: 'Projeto pausado por inatividade', free: 'Projeto sem uso por cerca de 7 dias é pausado (dá para reativar no painel).',
      ...(!st ? { lv: null, now: 'Verificando…' } : actDays != null && actDays <= 3 ? { lv: OK, now: `Coberto: o envio diário das 8h acessa o banco todo dia. Última atividade registrada: ${stamp(lastActivity)}.` }
        : actDays != null ? { lv: WARN, now: `Última atividade registrada: ${stamp(lastActivity)}. Se passar de 7 dias, o projeto pode ser pausado.` }
        : { lv: OK, now: 'Coberto: o envio diário das 8h acessa o banco todo dia.' }),
    },
    {
      risk: 'Perda de dados', free: 'Não tem backup automático com restauração (é do plano pago).',
      ...(!st ? { lv: null, now: 'Verificando…' } : backupOk ? { lv: OK, now: `Coberto: backup diário no seu Google Drive. Último: ${stamp(b.last_backup_at)} ✓.` }
        : b?.last_status === 'erro' ? { lv: BAD, now: `O último backup falhou${b.last_error ? `: ${b.last_error}` : ''}. Veja em Dados e Google Drive.` }
        : b?.last_backup_at ? { lv: WARN, now: `Último backup: ${stamp(b.last_backup_at)}. Confira em Dados e Google Drive.` }
        : { lv: BAD, now: 'Backup no Google Drive não ligado. Ligue em Dados e Google Drive — é ele que protege seus dados.' }),
    },
    {
      risk: 'Espaço do banco', free: `${DB_LIMIT_MB} MB no total — tudo o que está gravado no banco (dados, índices e tabelas do sistema).`,
      ...(!st ? { lv: null, now: 'Verificando…' }
        : u ? (p => ({ lv: p < 70 ? OK : p < 90 ? WARN : BAD, now: `${size(u.db_bytes)} usados de ${DB_LIMIT_MB} MB (${p.toFixed(1).replace('.', ',')}%). Comprovantes e documentos ficam no Google Drive, fora dessa conta.`, bar: p }))(u.db_bytes / DB_LIMIT * 100)
        : { lv: pct < 70 ? OK : pct < 90 ? WARN : BAD, now: `≈ ${mb ?? 1} MB (estimativa pelos seus registros). Para ver o tamanho real, rode o SQL supabase/2026-12-uso-supabase.sql.`, bar: pct }),
    },
    {
      risk: 'Tráfego (download)', free: 'Cerca de 5 GB por mês: tudo o que o banco envia (para o app e para as rotinas do servidor).',
      ...(!st ? { lv: null, now: 'Verificando…' }
        : u ? (p => ({ lv: p < 70 ? OK : p < 90 ? WARN : BAD, bar: p,
            now: `Este mês: ${size(u.egress_month)} de 5 GB (${p.toFixed(1).replace('.', ',')}%). Total medido${u.egress_since ? ` desde ${new Date(u.egress_since).toLocaleDateString('pt-BR')}` : ''}: ${size(u.egress_total)}. Medido pelo próprio app (o painel da Supabase pode mostrar um pouco mais).` }))(u.egress_month / EGRESS_LIMIT * 100)
        : { lv: OK, now: 'Para medir, rode o SQL supabase/2026-12-uso-supabase.sql; o app passa a somar cada download a partir daí.' }),
    },
    {
      risk: 'Usuários', free: 'Cerca de 50 mil usuários ativos por mês.',
      ...(!st ? { lv: null, now: 'Verificando…' }
        : u ? { lv: OK, now: `${u.users_total} usuário${u.users_total === 1 ? '' : 's'} cadastrado${u.users_total === 1 ? '' : 's'} · ${u.users_active_30d} ativo${u.users_active_30d === 1 ? '' : 's'} nos últimos 30 dias (de ${MAU_LIMIT.toLocaleString('pt-BR')}).` }
        : { lv: OK, now: 'Para contar, rode o SQL supabase/2026-12-uso-supabase.sql.' }),
    },
    { risk: 'Disponibilidade', free: 'Sem garantia de funcionamento (SLA); quedas raras podem acontecer.', lv: WARN, now: 'Aceitável para uso pessoal: se cair, volta sozinho e os dados não se perdem.' },
    { risk: 'Segurança', free: 'Igual ao plano pago.', lv: OK, now: 'Cada tabela só deixa você ver os seus dados; a chave de acesso total fica só no servidor (Vercel).' },
  ]
  const card = { ...s.card }
  return (<>
    <div style={card}>
      <div style={{ fontSize: 13, fontWeight: 600, color: T.muted, marginBottom: 4 }}>Plano gratuito do Supabase</div>
      <div style={{ fontSize: 12, color: T.muted, lineHeight: 1.45, marginBottom: 6 }}>O banco do app está no plano gratuito. Os limites podem mudar — confira em supabase.com/pricing.</div>
      {items.map(it => <PlanItem key={it.risk} it={it} />)}
      <div style={{ borderTop: `1px solid ${T.border}`, paddingTop: 10, marginTop: 2 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: T.text, marginBottom: 4 }}>Recomendado</div>
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: T.muted, lineHeight: 1.55 }}>
          <li>Manter o backup no Google Drive ligado e conferir a data do último.</li>
          <li>Testar a restauração uma vez com um backup recente.</li>
          <li>A cada trimestre, olhar no painel do Supabase em Settings → Usage.</li>
          <li>Plano pago só se chegar perto dos limites ou quiser backup com volta a qualquer momento.</li>
        </ul>
      </div>
    </div>
    <VercelPlan st={st} card={card} levels={{ OK, WARN, BAD }} />
  </>)
}

// ── Vercel (plano Hobby): onde o app e as funções do servidor rodam ──────────────
const FN_LIMIT = 12, CRON_LIMIT = 2, FN_TIMEOUT = 60
function VercelPlan({ st, card, levels: { OK, WARN, BAD } }) {
  const fns = typeof __API_FUNCTIONS__ !== 'undefined' ? __API_FUNCTIONS__ : null    // contadas ao gerar esta versão
  const crons = typeof __CRONS__ !== 'undefined' ? __CRONS__ : []
  const u = st?.usage, info = u?.last_cron_info || null
  const secs = info?.ms != null ? Math.round(info.ms / 1000) : null
  const cronHour = c => { const [mi, h] = String(c.schedule || '').split(' '); const bh = (+h - 3 + 24) % 24; return isNaN(bh) ? c.schedule : `${String(bh).padStart(2, '0')}h${mi !== '0' ? String(mi).padStart(2, '0') : ''}` }
  const items = [
    {
      risk: 'Funções do servidor', free: `Até ${FN_LIMIT} por versão publicada.`,
      ...(fns == null ? { lv: OK, now: 'O app usa 11.' } : { lv: fns >= FN_LIMIT ? BAD : fns >= FN_LIMIT - 1 ? WARN : OK, bar: fns / FN_LIMIT * 100,
        now: `${fns} de ${FN_LIMIT} em uso.${fns >= FN_LIMIT - 1 ? ' Perto do limite: funções novas entram dentro das que já existem (como foi feito com a FIPE).' : ''}` }),
    },
    {
      risk: 'Agendamentos (cron)', free: `Até ${CRON_LIMIT}, no máximo 1 vez por dia cada; o horário pode variar dentro da hora marcada.`,
      lv: crons.length > CRON_LIMIT ? BAD : OK,
      now: `${crons.length} de ${CRON_LIMIT}: ${crons.map(c => `envio diário às ${cronHour(c)} (pode rodar até ${cronHour(c).slice(0, 2)}h59)`).join('; ') || 'nenhum'}.${u?.last_cron_at ? ` Última execução: ${stamp(u.last_cron_at)}.` : ''}`,
    },
    {
      risk: 'Tempo de cada execução', free: `Cada chamada tem tempo máximo; o app pede até ${FN_TIMEOUT} s (leitura de PDF, backup e envio diário).`,
      ...(secs == null ? { lv: OK, now: u ? 'A duração do envio diário aparece após a próxima execução.' : 'Para ver a duração do envio diário, rode o SQL supabase/2026-12-uso-supabase.sql.' }
        : { lv: secs > FN_TIMEOUT * 0.8 ? BAD : secs > FN_TIMEOUT * 0.5 ? WARN : OK, bar: secs / FN_TIMEOUT * 100,
            now: `O último envio diário (com o backup no Drive) levou ${secs} s de ${FN_TIMEOUT} s.${secs > FN_TIMEOUT * 0.5 ? ' Está ficando longo: se passar do limite, o backup pode não terminar.' : ''}` }),
    },
    (() => {
      // execução cortada: começou (running_since) e não gravou o fim
      const cut = info?.running_since && Date.now() - new Date(info.running_since).getTime() > 3 * 60 * 1000
      const p = info?.push
      return {
        risk: 'Notificações do envio diário', free: 'Cada aviso novo vai para o celular na hora do envio; se a execução passar do tempo, os que faltavam não saem.',
        lv: cut ? BAD : p?.fail ? WARN : OK,
        now: cut ? `A execução de ${stamp(info.running_since)} não terminou (passou do tempo): avisos podem ter ficado só no sino, sem chegar ao celular.`
          : p ? `Último envio: ${p.ok} ${p.ok === 1 ? 'notificação entregue' : 'notificações entregues'} ao serviço de push${info.devices != null ? ` (${info.devices} ${info.devices === 1 ? 'aparelho' : 'aparelhos'})` : ''}${p.fail ? `; ${p.fail} falharam (${Object.entries(p.codes || {}).map(([c, n]) => `${n}× ${c === '410' || c === '404' ? 'aparelho expirado' : 'erro ' + c}`).join(', ')})` : ''}.`
          : 'O resultado das notificações aparece após o próximo envio diário.',
      }
    })(),
    { risk: 'Tamanho de cada envio', free: 'Até 4,5 MB por requisição ou resposta.', lv: OK, now: 'Comprovantes, documentos e PDFs são limitados a 3 MB (fotos são reduzidas); arquivos maiores abrem direto no Google Drive.' },
    { risk: 'Tráfego e chamadas', free: 'Cerca de 100 GB de transferência e 1 milhão de chamadas de função por mês.', lv: OK, now: 'Uso pessoal fica muito abaixo. A Vercel não deixa o app ler esse número: veja em vercel.com → projeto → Usage.' },
    { risk: 'Uso comercial', free: 'O plano gratuito (Hobby) é só para uso pessoal, não comercial.', lv: OK, now: 'Uso pessoal ✓. Se um dia o app for vendido ou usado por uma empresa, precisa do plano Pro.' },
    { risk: 'Disponibilidade', free: 'Sem garantia de funcionamento (SLA).', lv: WARN, now: 'Aceitável para uso pessoal. Se a Vercel cair, o app instalado abre, mas não sincroniza até voltar.' },
  ]
  return (
    <div style={card}>
      <div style={{ fontSize: 13, fontWeight: 600, color: T.muted, marginBottom: 4 }}>Plano gratuito da Vercel (Hobby)</div>
      <div style={{ fontSize: 12, color: T.muted, lineHeight: 1.45, marginBottom: 6 }}>A Vercel publica o app e roda as funções do servidor (IA, Google Drive, FIPE, envio diário). Os limites podem mudar — confira em vercel.com/pricing.</div>
      {items.map(it => <PlanItem key={it.risk} it={it} />)}
    </div>
  )
}

function PlanItem({ it }) {
  return (
        <div style={{ padding: '10px 0', borderTop: `1px solid ${T.border}` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span aria-hidden="true" style={{ fontSize: 14, width: 20 }}>{it.lv?.icon || '…'}</span>
            <span style={{ fontSize: 14, fontWeight: 600, color: T.text }}>{it.risk}</span>
          </div>
          <div style={{ paddingLeft: 28, marginTop: 3, display: 'flex', flexDirection: 'column', gap: 3 }}>
            <div style={{ fontSize: 12, color: T.muted, lineHeight: 1.4 }}><b style={{ fontWeight: 600 }}>No plano gratuito:</b> {it.free}</div>
            <div style={{ fontSize: 12.5, color: it.lv?.color || T.muted, lineHeight: 1.4 }}><b style={{ fontWeight: 600 }}>No app:</b> {it.now}</div>
            {it.bar != null && <div style={{ height: 6, borderRadius: 3, background: T.bg, overflow: 'hidden', marginTop: 2 }}><div style={{ height: '100%', width: `${Math.max(2, it.bar)}%`, background: it.lv.color }} /></div>}
          </div>
        </div>
  )
}
