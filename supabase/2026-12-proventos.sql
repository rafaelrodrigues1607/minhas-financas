-- FinançasPro — proventos da renda variável (dividendos, JCP, rendimentos de FII) recebidos na conta corrente
-- Cada recebimento fica ligado ao ativo pelo ticker (o mesmo nome da posição e das movimentações, ex.: HGLG11).
-- Rodar uma vez no SQL Editor do Supabase. Pode ser executado de novo sem problema.
create table if not exists invest_income (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  institution text not null,              -- 'inter'
  date date not null,
  product text not null default 'renda_variavel',
  asset text not null,                    -- ticker em maiúsculas: ITUB4, HGLG11...
  kind text not null,                     -- rendimento | dividendos | jcp | fracoes | outro
  quantity numeric(20,6),                 -- quantidade de cotas/ações que gerou o provento
  amount numeric(14,2) not null,
  dedupe_key text not null,               -- evita duplicar ao rodar de novo ou com extratos que se sobrepõem
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index if not exists invest_income_user_date on invest_income (user_id, date);
alter table invest_income enable row level security;
drop policy if exists "own invest_income" on invest_income;
create policy "own invest_income" on invest_income for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
