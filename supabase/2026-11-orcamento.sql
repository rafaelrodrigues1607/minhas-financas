-- FinançasPro — orçamento por categoria
-- Só acrescenta tabelas novas. Pode rodar mais de uma vez.

-- Limite mensal por categoria. Vale a partir de (year, month) até um limite mais novo;
-- only_month = true muda só aquele mês. amount 0 = sem limite a partir dali.
create table if not exists category_budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  year smallint not null,
  month smallint not null check (month between 1 and 12),
  amount numeric(12,2) not null default 0,
  only_month boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Avisos de 80% e 100% já enviados (para o push não repetir todo dia)
create table if not exists budget_alerts_sent (
  user_id uuid not null references auth.users(id) on delete cascade,
  year smallint not null,
  month smallint not null,
  level smallint not null,           -- 80 ou 100
  sent_at timestamptz not null default now()
);

-- category_id com o mesmo tipo do id da tabela categories (uuid ou número)
do $$
declare t text;
begin
  select format_type(atttypid, atttypmod) into t from pg_attribute where attrelid = 'categories'::regclass and attname = 'id';
  execute format('alter table category_budgets add column if not exists category_id %s not null references categories(id) on delete cascade', t);
  execute format('alter table budget_alerts_sent add column if not exists category_id %s not null references categories(id) on delete cascade', t);
end $$;

create unique index if not exists category_budgets_unique on category_budgets (user_id, category_id, year, month, only_month);
create unique index if not exists budget_alerts_sent_unique on budget_alerts_sent (user_id, category_id, year, month, level);

alter table category_budgets enable row level security;
drop policy if exists "own category_budgets" on category_budgets;
create policy "own category_budgets" on category_budgets for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
alter table budget_alerts_sent enable row level security;   -- só o servidor grava
