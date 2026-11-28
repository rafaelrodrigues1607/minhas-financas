-- FinançasPro — investimentos importados dos extratos do banco (começando pelo Inter)
-- Só acrescenta tabelas novas; não altera nada do que existe (a tabela investments continua igual).
-- Rodar uma vez no SQL Editor do Supabase. Pode ser executado de novo sem problema.

-- Extratos importados (período de movimentações ou data da posição)
create table if not exists invest_statements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  institution text not null,              -- 'inter' (outros bancos no futuro)
  kind text not null,                     -- 'movimentacoes' | 'posicao'
  start_date date,
  end_date date not null,
  initial_total numeric(14,2),            -- patrimônio no início do período (movimentações)
  final_total numeric(14,2),              -- patrimônio no fim do período / total da posição
  created_at timestamptz not null default now(),
  unique (user_id, institution, kind, start_date, end_date)
);

-- Cada aplicação, resgate, compra ou contribuição
create table if not exists invest_movements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  institution text not null,
  date date not null,
  product text not null,                  -- tesouro | renda_fixa | renda_variavel | previdencia | time_deposit
  asset text not null,                    -- ex.: Tesouro IPCA 2032, HGLG11, CDB Pós DI Liquidez Diária
  code text,                              -- código do ativo no banco (ex.: CDBC253WB4B)
  quantity numeric(20,6),
  amount numeric(14,2) not null,          -- positivo = entrada (aplicação), negativo = saída (resgate)
  currency text not null default 'BRL',
  iof_pct numeric(8,2),
  ir_pct numeric(8,2),
  net_amount numeric(14,2),
  dedupe_key text not null,               -- evita duplicar ao importar períodos que se sobrepõem
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index if not exists invest_movements_user_date on invest_movements (user_id, date);

-- Posição de cada aplicação numa data (foto do extrato de posição)
create table if not exists invest_positions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  institution text not null,
  snapshot_date date not null,
  product text not null,
  asset_group text not null,              -- agrupador (ex.: Tesouro IPCA 2032, CDB Pós DI Liquidez Diária)
  asset text not null,                    -- a aplicação (ex.: código do CDB) ou o ativo
  code text,
  application_date date,
  maturity_date date,
  quantity numeric(20,6),
  invested numeric(14,2),                 -- valor aplicado (quando o extrato informa)
  gross numeric(14,2) not null,           -- valor bruto atual
  net numeric(14,2),                      -- valor líquido (quando o extrato informa)
  rate text,
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index if not exists invest_positions_user_date on invest_positions (user_id, snapshot_date);

alter table invest_statements enable row level security;
alter table invest_movements enable row level security;
alter table invest_positions enable row level security;
drop policy if exists "own invest_statements" on invest_statements;
create policy "own invest_statements" on invest_statements for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "own invest_movements" on invest_movements;
create policy "own invest_movements" on invest_movements for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "own invest_positions" on invest_positions;
create policy "own invest_positions" on invest_positions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
