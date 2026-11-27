// Regras de fatura de cartão usadas no app e no servidor.
// A IA devolve os dados da fatura; aqui conferimos, completamos e transformamos em linhas do banco.

export const round2 = n => Math.round((Number(n) || 0) * 100) / 100

export function addMonths(year, month, k) {
  const idx = year * 12 + (month - 1) + k
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 }
}

// Data "DD/MM" sem ano → data completa. O ano vem do vencimento da fatura:
// uma compra à vista é de ~1 mês antes; a parcela n de uma compra é de ~n meses antes.
export function inferPurchaseDate(ddmm, dueDate, installmentNumber) {
  const m = /^(\d{1,2})\/(\d{1,2})/.exec(ddmm || '')
  if (!m || !dueDate) return null
  const day = +m[1], month = +m[2]
  const [dy, dm] = dueDate.split('-').map(Number)
  const back = Math.max(1, installmentNumber || 1)
  const expected = addMonths(dy, dm, -back)
  const target = expected.year * 12 + expected.month
  let best = null
  for (const y of [dy - 2, dy - 1, dy]) {
    const diff = Math.abs(y * 12 + month - target)
    if (!best || diff < best.diff) best = { y, diff }
  }
  return `${best.y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

// "ABASTEC*abastece ai" → "ABASTEC" · "SHOPEE *RoyalsCommerce" → "SHOPEE" · "TAG CAIXA" → "TAG CAIXA"
export function normalizeMerchant(description) {
  let s = String(description || '').toUpperCase()
  if (s.includes('*')) s = s.split('*')[0]
  s = s.normalize('NFD').replace(/[̀-ͯ]/g, '')
  s = s.replace(/\d+\s*(DE|\/)\s*\d+/g, ' ').replace(/[^A-Z ]/g, ' ').replace(/\s+/g, ' ').trim()
  return s.split(' ').slice(0, 2).join(' ')
}

export function purchaseKey(item) {
  return [normalizeMerchant(item.description), item.purchase_date || '', item.installment_total || 1, round2(item.amount).toFixed(2)].join('|')
}

const sumBy = (items, kinds) => round2(items.filter(i => kinds.includes(i.kind)).reduce((a, i) => a + Math.abs(Number(i.amount) || 0), 0))

// Confere a leitura contra os números impressos pelo banco.
export function checkInvoice(data) {
  const items = data?.items || []
  const debits = sumBy(items, ['purchase', 'fee'])
  const credits = sumBy(items, ['credit'])
  const previous = sumBy(items, ['previous_balance'])
  const payments = sumBy(items, ['payment'])
  const computed = round2(debits - credits + previous - payments)
  const missingTotal = data?.statement_total == null
  const printed = missingTotal ? null : round2(data.statement_total)
  const diff = missingTotal ? null : round2(printed - computed)

  const open = items.filter(i => i.kind === 'purchase' && i.installment_total > 1 && i.installment_number < i.installment_total)
  const nextComputed = round2(open.reduce((a, i) => a + Math.abs(i.amount), 0))
  const remainingComputed = round2(open.reduce((a, i) => a + Math.abs(i.amount) * (i.installment_total - i.installment_number), 0))
  const opt = (printedVal, computedVal) => printedVal == null ? null : { printed: round2(printedVal), computed: computedVal, ok: Math.abs(round2(printedVal) - computedVal) < 0.01 }

  return {
    computed, printed, diff, missingTotal,
    ok: !missingTotal && Math.abs(diff) < 0.01 && items.length > 0,
    nextInvoice: opt(data?.next_invoice_forecast, nextComputed),
    remaining: opt(data?.remaining_installments_total, remainingComputed),
    nextComputed, remainingComputed,
  }
}

// Linhas para card_invoice_items: as compras da fatura + as parcelas futuras previstas.
// period: mês do lançamento no app (se diferente do vencimento impresso, prevalece o do app)
export function buildRows(data, { userId, cardId, categoryFor, period }) {
  const [dueYear, dueMonth] = period ? [period.year, period.month] : data.due_date.split('-').map(Number)
  const real = []
  const projected = []
  for (const it of data.items || []) {
    if (!['purchase', 'fee', 'credit'].includes(it.kind)) continue
    const n = it.installment_total > 1 ? it.installment_number : null
    const N = it.installment_total > 1 ? it.installment_total : null
    const purchase_date = inferPurchaseDate(it.date, data.due_date, n)
    const amount = round2(it.kind === 'credit' ? -Math.abs(it.amount) : Math.abs(it.amount))
    const base = {
      user_id: userId, card_id: cardId,
      purchase_date, description: it.description.trim(), amount, kind: it.kind,
      installment_number: n, installment_total: N,
      card_digits: it.card_last_digits || null,
      category_id: categoryFor ? categoryFor(it) : null,
    }
    base.purchase_key = purchaseKey(base)
    real.push({ ...base, due_year: dueYear, due_month: dueMonth, projected: false })
    if (N && n < N && it.kind === 'purchase') {
      for (let k = 1; k <= N - n; k++) {
        const { year, month } = addMonths(dueYear, dueMonth, k)
        projected.push({ ...base, installment_number: n + k, due_year: year, due_month: month, projected: true })
      }
    }
  }
  return { dueYear, dueMonth, real, projected }
}

export const KIND_LABEL = { purchase: 'Compra', fee: 'Tarifa', credit: 'Crédito', payment: 'Pagamento', previous_balance: 'Saldo anterior' }
