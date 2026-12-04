// Extrato da conta corrente do Inter (CSV) → proventos da renda variável
// (linhas "Crédito Evento B3": dividendos, juros sobre capital, rendimentos de FII e venda de frações).
// CDB, Tesouro e o resto do extrato ficam de fora. Cada provento é ligado ao ativo pelo ticker (ex.: HGLG11).
// Usado pelo app (importação) e por scripts/proventos-inter.mjs — sem dependências, roda no navegador e no Node.

const KIND = [[/^rendimento/i, 'rendimento'], [/^dividendo/i, 'dividendos'], [/^juros/i, 'jcp'], [/^fra[cç]/i, 'fracoes']]
export const INCOME_KINDS = { rendimento: 'Rendimento', dividendos: 'Dividendos', jcp: 'Juros s/ capital', fracoes: 'Venda de frações', outro: 'Outro' }
const iso = br => { const [d, m, y] = br.trim().split('/'); return `${y}-${m}-${d}` }

export function parseIncomeLine(line) {
  const [data, hist, desc, valor] = String(line).split(';')
  if (!/evento b3/i.test(hist || '') || !/^\d{2}\/\d{2}\/\d{4}$/.test((data || '').trim())) return null
  const m = String(desc).replace(/\*\s*Prov\s*\*/i, '').trim().match(/^(.*?)\s+(\d+)?\s*([A-Za-z]{4}\d{1,2})$/)
  if (!m) return null
  const tipo = m[1].trim()
  return {
    date: iso(data), asset: m[3].toUpperCase(), kind: (KIND.find(([re]) => re.test(tipo)) || [, 'outro'])[1],
    quantity: m[2] ? Number(m[2]) : null, amount: Number(String(valor).replace(/\./g, '').replace(',', '.')),
  }
}

// Ticker do jeito da posição: maiúsculas, sem o "F" do mercado fracionário (ITUB4F → ITUB4)
export const normTicker = t => String(t || '').trim().toUpperCase().replace(/^([A-Z]{4}\d{1,2})F$/, '$1')

// Ordena e põe a dedupe_key: mesmo dia, ativo, tipo e valor aparecendo duas vezes = dois créditos de verdade (#2)
export function withIncomeKeys(list, institution = 'inter') {
  const rows = list.map(r => ({ ...r, asset: normTicker(r.asset), amount: Math.round(Number(r.amount) * 100) / 100 })).filter(r => r.asset && r.amount > 0)
    .sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0)
  const seen = {}
  for (const r of rows) {
    const base = `${institution}|${r.date}|${r.asset}|${r.kind}|${r.amount.toFixed(2)}`
    seen[base] = (seen[base] || 0) + 1
    r.dedupe_key = seen[base] > 1 ? `${base}#${seen[base]}` : base
  }
  return rows
}
export const incomeTotal = rows => Math.round(rows.reduce((a, r) => a + r.amount, 0) * 100) / 100

// { start, end, rows } — rows já com dedupe_key (o mesmo crédito em dois extratos não duplica)
export function parseInterAccountCsv(text) {
  const lines = String(text).replace(/^﻿/, '').split(/\r?\n/)
  if (!lines.some(l => /^data lan[cç]amento;/i.test(l.trim()))) throw new Error('Este arquivo não parece o extrato da conta corrente do Inter em CSV.')
  const period = lines.map(l => l.match(/^\s*per[ií]odo\s*;\s*(\d{2}\/\d{2}\/\d{4})\s*a\s*(\d{2}\/\d{2}\/\d{4})/i)).find(Boolean)
  const rows = withIncomeKeys(lines.map(parseIncomeLine).filter(Boolean))
  const dates = rows.map(r => r.date)
  return {
    start: period ? iso(period[1]) : dates[0] || null,
    end: period ? iso(period[2]) : dates[dates.length - 1] || null,
    rows, total: incomeTotal(rows),
  }
}
