// Lê o extrato da conta corrente do Inter (CSV) e gera o SQL com os proventos da renda variável
// (linhas "Crédito Evento B3": dividendos, juros sobre capital, rendimentos de FII e venda de frações).
// CDB, Tesouro e o resto do extrato ficam de fora. Cada provento é ligado ao ativo pelo ticker.
//
// Uso:  node scripts/proventos-inter.mjs Extrato.csv > proventos.sql
// Depois rode o proventos.sql no SQL Editor do Supabase (ele já cria a tabela, se faltar).
// Pode rodar de novo com extratos que se sobrepõem: nada é duplicado.
import fs from 'node:fs'

const file = process.argv[2]
if (!file) { console.error('Uso: node scripts/proventos-inter.mjs Extrato.csv > proventos.sql'); process.exit(1) }
const lines = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/)

const KIND = [[/^rendimento/i, 'rendimento'], [/^dividendo/i, 'dividendos'], [/^juros/i, 'jcp'], [/^fra[cç]/i, 'fracoes']]
export function parseLine(line) {
  const [data, hist, desc, valor] = line.split(';')
  if (!/evento b3/i.test(hist || '') || !/^\d{2}\/\d{2}\/\d{4}$/.test((data || '').trim())) return null
  const m = String(desc).replace(/\*\s*Prov\s*\*/i, '').trim().match(/^(.*?)\s+(\d+)?\s*([A-Za-z]{4}\d{1,2})$/)
  if (!m) return null
  const [d, mo, y] = data.trim().split('/')
  const tipo = m[1].trim()
  return {
    date: `${y}-${mo}-${d}`, asset: m[3].toUpperCase(), kind: (KIND.find(([re]) => re.test(tipo)) || [, 'outro'])[1],
    quantity: m[2] ? Number(m[2]) : null, amount: Number(String(valor).replace(/\./g, '').replace(',', '.')),
  }
}

const rows = lines.map(parseLine).filter(r => r && r.amount > 0).sort((a, b) => a.date < b.date ? -1 : 1)
// mesmo dia, ativo, tipo e valor aparecendo duas vezes = dois créditos de verdade (#2)
const seen = {}
for (const r of rows) {
  const base = `inter|${r.date}|${r.asset}|${r.kind}|${r.amount.toFixed(2)}`
  seen[base] = (seen[base] || 0) + 1
  r.key = seen[base] > 1 ? `${base}#${seen[base]}` : base
}
const q = v => v == null ? 'null' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`
const total = rows.reduce((a, r) => a + r.amount, 0)
// a criação da tabela vai junto: o arquivo gerado roda sozinho, numa vez só
const tableSql = fs.readFileSync(new URL('../supabase/2026-12-proventos.sql', import.meta.url), 'utf8')
const out = [
  `-- FinançasPro — proventos da renda variável (Inter) · ${rows.length} recebimentos · total R$ ${total.toFixed(2).replace('.', ',')}`,
  `-- Já cria a tabela (se ainda não existir). Pode ser executado de novo: não duplica nada.`,
  tableSql.trim(),
  ``,
  `-- Se houver mais de um usuário no app, preencha v_email com o e-mail de login.`,
  `do $$`,
  `declare v_email text := ''; v_user uuid; n int;`,
  `begin`,
  `  if v_email <> '' then select id into v_user from auth.users where email = v_email;`,
  `  else select count(*) into n from auth.users; if n <> 1 then raise exception 'Há % usuários: preencha v_email no início do script', n; end if; select id into v_user from auth.users; end if;`,
  `  if v_user is null then raise exception 'Usuário não encontrado'; end if;`,
  `  insert into invest_income (user_id, institution, date, product, asset, kind, quantity, amount, dedupe_key) values`,
  rows.map(r => `    (v_user, 'inter', ${q(r.date)}, 'renda_variavel', ${q(r.asset)}, ${q(r.kind)}, ${q(r.quantity)}, ${r.amount.toFixed(2)}, ${q(r.key)})`).join(',\n'),
  `  on conflict (user_id, dedupe_key) do nothing;`,
  `end $$;`,
]
process.stdout.write(out.join('\n') + '\n')
console.error(`${rows.length} proventos, total R$ ${total.toFixed(2)}`)
