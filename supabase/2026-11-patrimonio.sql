-- Patrimônio → Bens (imóvel, veículo…): valor estimado, financiamento e custos (recorrentes ligados e anuais). Aditivo.
create table if not exists public.assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  kind text not null default 'imovel',
  value numeric(14,2) not null default 0,
  value_date date,
  loan_rule_id uuid references public.recurring_rules(id) on delete set null,   -- parcelas do financiamento (lançamento parcelado)
  loan_balance numeric(14,2),                                                    -- saldo devedor informado (senão: parcelas restantes)
  notes text,
  status text not null default 'active',
  created_at timestamptz not null default now()
);
create index if not exists assets_user on public.assets (user_id, created_at);
alter table public.assets enable row level security;
drop policy if exists "own assets" on public.assets;
create policy "own assets" on public.assets for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table if not exists public.asset_costs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  asset_id uuid not null references public.assets(id) on delete cascade,
  name text not null,
  mode text not null default 'annual',            -- 'rule' (lançamento recorrente ligado) | 'annual' (valor por ano) | 'monthly' (valor por mês)
  recurring_rule_id uuid references public.recurring_rules(id) on delete set null,
  amount numeric(12,2) not null default 0,         -- annual: total do ano; monthly: por mês
  due_month smallint,                              -- annual: mês do (1º) pagamento
  due_day smallint,
  installments smallint not null default 1,        -- annual: em quantas vezes (ex.: IPTU 10x)
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists asset_costs_asset on public.asset_costs (asset_id, sort_order);
alter table public.asset_costs enable row level security;
drop policy if exists "own asset_costs" on public.asset_costs;
create policy "own asset_costs" on public.asset_costs for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
