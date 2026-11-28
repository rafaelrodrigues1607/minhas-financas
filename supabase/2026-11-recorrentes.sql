-- FinançasPro — lançamentos recorrentes e parcelados
-- Só acrescenta (tabela nova + duas colunas opcionais); não altera nada do que existe.
-- Rodar uma vez no SQL Editor do Supabase. Pode ser executado de novo sem problema.

create table if not exists recurring_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  description text not null,
  type text not null default 'expense',
  amount numeric(12,2) not null default 0,
  payment_method text,
  empregador text,
  day smallint,                         -- dia do vencimento no mês
  start_year smallint not null,
  start_month smallint not null,
  mode text not null default 'forever', -- forever | count | until
  total_count smallint,                 -- mode = count
  end_date date,                        -- mode = until
  skips text[] not null default '{}',   -- meses pulados, 'AAAA-MM'
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- category_id com o mesmo tipo do id da tabela categories
do $$
declare t text;
begin
  select format_type(atttypid, atttypmod) into t
  from pg_attribute where attrelid = 'categories'::regclass and attname = 'id';
  execute format('alter table recurring_rules add column if not exists category_id %s references categories(id) on delete set null', t);
end $$;

-- De qual repetição veio cada lançamento (vazio nos lançamentos comuns)
alter table transactions add column if not exists recurring_id uuid references recurring_rules(id) on delete set null;
alter table transactions add column if not exists recurrence_index smallint;

alter table recurring_rules enable row level security;
drop policy if exists "own recurring_rules" on recurring_rules;
create policy "own recurring_rules" on recurring_rules for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
