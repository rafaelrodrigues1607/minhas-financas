// Lê o extrato da conta corrente do Inter (CSV) e gera o SQL com os proventos da renda variável
// (linhas "Crédito Evento B3": dividendos, juros sobre capital, rendimentos de FII e venda de frações).
// CDB, Tesouro e o resto do extrato ficam de fora. Cada provento é ligado ao ativo pelo ticker.
//
// Uso:  node scripts/proventos-inter.mjs Extrato.csv > proventos.sql
// Depois rode o proventos.sql no SQL Editor do Supabase (ele já cria a tabela, se faltar).
// Pode rodar de novo com extratos que se sobrepõem: nada é duplicado.
import fs from 'node:fs'
import { parseInterAccountCsv } from '../src/lib/proventos.js'

const file = process.argv[2]
if (!file) { console.error('Uso: node scripts/proventos-inter.mjs Extrato.csv > proventos.sql'); process.exit(1) }
const { rows } = parseInterAccountCsv(fs.readFileSync(file, 'utf8'))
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
  rows.map(r => `    (v_user, 'inter', ${q(r.date)}, 'renda_variavel', ${q(r.asset)}, ${q(r.kind)}, ${q(r.quantity)}, ${r.amount.toFixed(2)}, ${q(r.dedupe_key)})`).join(',\n'),
  `  on conflict (user_id, dedupe_key) do nothing;`,
  `end $$;`,
]
process.stdout.write(out.join('\n') + '\n')
console.error(`${rows.length} proventos, total R$ ${total.toFixed(2)}`)
