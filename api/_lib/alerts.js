// Regras dos avisos diários (usadas pelo cron). Funções puras para poder testar.
// Cada aviso sai como { kind, tag, vars, target }: o texto vem do modelo do usuário (src/lib/notifCatalog.js)
// e target diz para onde o toque na notificação leva.

const brl = v => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0)
const dm = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

// diffDays: hoje - vencimento, em dias (negativo = ainda vai vencer)
export function daysFromDue(todayIso, dueIso) {
  const a = Date.UTC(+todayIso.slice(0, 4), +todayIso.slice(5, 7) - 1, +todayIso.slice(8, 10))
  const b = Date.UTC(+dueIso.slice(0, 4), +dueIso.slice(5, 7) - 1, +dueIso.slice(8, 10))
  return Math.round((a - b) / 86400000)
}
const quando = d => d === 0 ? 'hoje' : d === 1 ? 'amanhã' : `em ${d} dias`

// Avisos de um lançamento pendente para hoje, de acordo com as preferências do usuário.
// imported: Set de `${card_id}@${ano}-${mes}` com fatura já importada
export function alertsFor(tx, settings, todayIso, { imported = new Set(), cardName = null } = {}) {
  if (!tx.transaction_date) return []
  const diff = daysFromDue(todayIso, tx.transaction_date)
  const out = []
  const isCard = !!tx.card_id
  const [y, m] = tx.transaction_date.split('-').map(Number)
  const valor = Number(tx.amount_actual) > 0 ? brl(tx.amount_actual) : 'valor ainda não informado'
  const venc = dm(tx.transaction_date)
  const target = isCard ? { tab: 'cards', params: { cardId: tx.card_id, year: y, month: m } } : { tab: 'transactions', params: { year: y, month: m, txId: tx.id } }
  const cardDays = Number(settings.card_alert_days) || 3
  const dueDays = Number(settings.due_days) || 1
  const overdueDays = Number(settings.overdue_days) || 5
  const nome = isCard ? (cardName || tx.description) : tx.description

  if (isCard) {
    if (settings.alert_cards !== false && (diff === -cardDays || diff === 0)) {
      const d = -diff
      out.push({ kind: 'card', tag: `card-${tx.id}-${d === 0 ? 'today' : 'before'}`, target, vars: { cartao: nome, valor, vencimento: venc, quando: quando(d), dias: String(d) } })
    }
    if (settings.alert_card_import !== false && diff <= 0 && -diff <= cardDays && !imported.has(`${tx.card_id}@${y}-${m}`)) {
      out.push({ kind: 'card_import', tag: `import-${tx.id}`, target, vars: { cartao: nome, vencimento: venc } })
    }
  } else if (settings.alert_day_before !== false && diff === -dueDays) {
    const d = dueDays
    out.push({ kind: 'due', tag: `due-${tx.id}-${d}`, target, vars: { descricao: nome, valor, vencimento: venc, quando: quando(d), dias: String(d) } })
  }

  if (diff >= 1 && diff <= overdueDays && settings.alert_overdue !== false) {
    out.push({ kind: 'overdue', tag: `overdue-${tx.id}-${todayIso}`, target,
      vars: { descricao: isCard ? `Fatura ${nome}` : nome, valor, vencimento: venc, atraso: `há ${diff} ${diff === 1 ? 'dia' : 'dias'}`, dias: String(diff) } })
  }
  return out
}
