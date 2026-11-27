// Regras dos avisos diários (usadas pelo cron). Função pura para poder testar.

const brl = v => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0)
const dm = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
const ICON = '/icons/icon-192.png'

// diffDays: hoje - vencimento, em dias (negativo = ainda vai vencer)
export function daysFromDue(todayIso, dueIso) {
  const a = Date.UTC(+todayIso.slice(0, 4), +todayIso.slice(5, 7) - 1, +todayIso.slice(8, 10))
  const b = Date.UTC(+dueIso.slice(0, 4), +dueIso.slice(5, 7) - 1, +dueIso.slice(8, 10))
  return Math.round((a - b) / 86400000)
}

// Avisos de um lançamento pendente para hoje, de acordo com as preferências do usuário
export function alertsFor(tx, settings, todayIso) {
  if (!tx.transaction_date) return []
  const diff = daysFromDue(todayIso, tx.transaction_date)
  const out = []
  const isCard = !!tx.card_id
  const cardsOn = settings.alert_cards !== false
  const cardDays = Number(settings.card_alert_days) || 3
  const overdueDays = Number(settings.overdue_days) || 5

  if (isCard && cardsOn) {
    const amount = Number(tx.amount_actual) > 0 ? brl(tx.amount_actual) : 'valor ainda não informado'
    if (diff === -cardDays) {
      out.push({ title: `💳 Fatura ${tx.description} vence em ${cardDays} ${cardDays === 1 ? 'dia' : 'dias'}`, body: `${amount} · vence ${dm(tx.transaction_date)}`, icon: ICON, tag: `card-${tx.id}-before` })
    } else if (diff === 0) {
      out.push({ title: `💳 Fatura ${tx.description} vence hoje`, body: amount, icon: ICON, tag: `card-${tx.id}-today` })
    }
  } else if (!isCard && diff === -1 && settings.alert_day_before) {
    out.push({ title: '⚠️ Despesa vence amanhã', body: tx.description, icon: ICON, tag: `due-${tx.id}` })
  }

  if (diff >= 1 && diff <= overdueDays && settings.alert_overdue) {
    out.push({
      title: `🚨 ${isCard ? `Fatura ${tx.description}` : 'Despesa'} atrasada há ${diff} dia${diff > 1 ? 's' : ''}`,
      body: isCard ? brl(tx.amount_actual) : tx.description,
      icon: ICON, tag: `overdue-${tx.id}-${todayIso}`,
    })
  }
  return out
}
