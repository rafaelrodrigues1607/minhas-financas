// Avisos do sininho, calculados a partir dos lançamentos pendentes (funciona também no APK, sem push)

const brl = v => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0)
const dm = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

export function todayIso() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
}
export function shiftIso(iso, days) {
  const t = new Date(iso + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + days); return t.toISOString().slice(0, 10)
}
// hoje - vencimento, em dias (positivo = atrasado)
export function daysLate(today, due) {
  return Math.round((Date.parse(today + 'T12:00:00Z') - Date.parse(due + 'T12:00:00Z')) / 86400000)
}

// txs: despesas pendentes com data; cards: cartões cadastrados; imported: Set("cardId@ano-mes") de faturas importadas
export function buildNotifications({ txs, cards = [], imported = new Set(), cardDays = 3, today = todayIso() }) {
  const out = []
  for (const tx of txs) {
    if (!tx.transaction_date) continue
    const late = daysLate(today, tx.transaction_date)
    const [y, m] = tx.transaction_date.split('-').map(Number)
    const card = tx.card_id ? cards.find(c => String(c.id) === String(tx.card_id)) : null
    const name = card ? card.name : tx.description
    const target = card ? { tab: 'cards', params: { cardId: card.id, year: y, month: m } } : { tab: 'transactions', params: { year: y, month: m } }
    const amount = Number(tx.amount_actual) > 0 ? brl(tx.amount_actual) : 'valor ainda não informado'

    if (late > 0) {
      out.push({ id: `late-${tx.id}`, icon: '🚨', level: 3, date: tx.transaction_date, target,
        title: card ? `Fatura ${name} atrasada` : `${name} está atrasada`,
        body: `há ${late} ${late === 1 ? 'dia' : 'dias'} · ${amount} · venceu ${dm(tx.transaction_date)}` })
    } else if (card && -late <= cardDays) {
      const days = -late
      out.push({ id: `card-${tx.id}`, icon: '💳', level: days === 0 ? 2 : 1, date: tx.transaction_date, target,
        title: days === 0 ? `Fatura ${name} vence hoje` : `Fatura ${name} vence em ${days} ${days === 1 ? 'dia' : 'dias'}`,
        body: `${amount} · vence ${dm(tx.transaction_date)}` })
      if (!imported.has(`${card.id}@${y}-${m}`)) {
        out.push({ id: `import-${tx.id}`, icon: '📄', level: 0, date: tx.transaction_date, target,
          title: `Importe a fatura ${name}`, body: 'Vence em breve e as compras ainda não foram importadas' })
      }
    } else if (!card && -late <= 1) {
      out.push({ id: `due-${tx.id}`, icon: '⚠️', level: late === 0 ? 2 : 1, date: tx.transaction_date, target,
        title: late === 0 ? `${name} vence hoje` : `${name} vence amanhã`, body: amount })
    }
  }
  return out.sort((a, b) => b.level - a.level || a.date.localeCompare(b.date))
}

const SEEN = 'notif-seen'
export function getSeen() { try { return new Set(JSON.parse(localStorage.getItem(SEEN) || '[]')) } catch { return new Set() } }
export function markSeen(ids) {
  const s = getSeen(); ids.forEach(id => s.add(id))
  try { localStorage.setItem(SEEN, JSON.stringify([...s].slice(-500))) } catch {}
}
