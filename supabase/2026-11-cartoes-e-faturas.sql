-- FinançasPro — cartões de crédito, detalhe de faturas e leitura com IA
-- Rodar uma vez no SQL Editor do Supabase. Pode ser executado de novo sem problema.

-- Ordem manual das transações (caso ainda não tenha rodado)
alter table transactions add column if not exists sort_order integer;

-- Cartões
create table if not exists credit_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  closing_day smallint,
  due_day smallint,
  credit_limit numeric(12,2),
  created_at timestamptz not null default now()
);

-- O lançamento "Fatura X" em Transações aponta para o cartão
alter table transactions add column if not exists card_id uuid references credit_cards(id) on delete set null;

-- Compras dentro de cada fatura (por cartão e mês de vencimento)
create table if not exists card_invoice_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  card_id uuid not null references credit_cards(id) on delete cascade,
  due_year smallint not null,
  due_month smallint not null,
  purchase_date date,
  description text not null,
  amount numeric(12,2) not null,            -- positivo = débito, negativo = crédito/estorno
  kind text not null default 'purchase',    -- purchase | fee | credit
  installment_number smallint,
  installment_total smallint,
  card_digits text,                         -- final do cartão (físico/virtual/adicional)
  purchase_key text,                        -- identifica a mesma compra parcelada entre faturas
  projected boolean not null default false, -- parcela futura prevista (ainda não veio na fatura)
  created_at timestamptz not null default now()
);
create index if not exists card_invoice_items_month on card_invoice_items (user_id, card_id, due_year, due_month);
create index if not exists card_invoice_items_key on card_invoice_items (card_id, purchase_key);

-- Categorias aprendidas pelo nome do estabelecimento
create table if not exists category_rules (
  user_id uuid not null references auth.users(id) on delete cascade,
  pattern text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, pattern)
);

-- category_id com o mesmo tipo do id da tabela categories (uuid ou número)
do $$
declare t text;
begin
  select format_type(atttypid, atttypmod) into t
  from pg_attribute where attrelid = 'categories'::regclass and attname = 'id';
  execute format('alter table card_invoice_items add column if not exists category_id %s references categories(id) on delete set null', t);
  execute format('alter table category_rules add column if not exists category_id %s references categories(id) on delete cascade', t);
end $$;

-- Registro de uso da IA (gravado só pelo servidor)
create table if not exists ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  model text,
  input_tokens integer,
  output_tokens integer,
  cost_usd numeric(10,6),
  created_at timestamptz not null default now()
);
create index if not exists ai_usage_user_month on ai_usage (user_id, created_at);

-- Segurança: cada usuário só enxerga os próprios dados
alter table credit_cards enable row level security;
alter table card_invoice_items enable row level security;
alter table category_rules enable row level security;
alter table ai_usage enable row level security;

drop policy if exists "own credit_cards" on credit_cards;
create policy "own credit_cards" on credit_cards for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "own card_invoice_items" on card_invoice_items;
create policy "own card_invoice_items" on card_invoice_items for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "own category_rules" on category_rules;
create policy "own category_rules" on category_rules for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "read own ai_usage" on ai_usage;
create policy "read own ai_usage" on ai_usage for select using (auth.uid() = user_id);
