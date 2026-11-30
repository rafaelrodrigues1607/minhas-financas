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

-- Parte 2: avisos dos custos, gastos avulsos no bem e histórico do valor
alter table notification_settings add column if not exists alert_assets boolean not null default true;
alter table notification_settings add column if not exists asset_days smallint not null default 7;
alter table transactions add column if not exists asset_id uuid references public.assets(id) on delete set null;
alter table card_invoice_items add column if not exists asset_id uuid references public.assets(id) on delete set null;
create index if not exists transactions_asset on transactions (asset_id) where asset_id is not null;
create index if not exists card_invoice_items_asset on card_invoice_items (asset_id) where asset_id is not null;
create table if not exists public.asset_values (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  asset_id uuid not null references public.assets(id) on delete cascade,
  value_date date not null,
  value numeric(14,2) not null,
  note text,
  created_at timestamptz not null default now()
);
create unique index if not exists asset_values_unique on public.asset_values (asset_id, value_date);
alter table public.asset_values enable row level security;
drop policy if exists "own asset_values" on public.asset_values;
create policy "own asset_values" on public.asset_values for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Parte 3: custos do bem vindos das transações marcadas (IPVA, seguro, IPTU…), sem valor digitado
alter table transactions add column if not exists asset_cost_id uuid references public.asset_costs(id) on delete set null;
alter table card_invoice_items add column if not exists asset_cost_id uuid references public.asset_costs(id) on delete set null;
create index if not exists transactions_asset_cost on transactions (asset_cost_id) where asset_cost_id is not null;
create index if not exists card_invoice_items_asset_cost on card_invoice_items (asset_cost_id) where asset_cost_id is not null;

-- Data do pagamento (guardada ao marcar como pago)
alter table transactions add column if not exists paid_at date;

-- Bens: data e valor da compra e da venda (bem vendido sai do patrimônio e para de gerar avisos)
alter table public.assets add column if not exists acquired_at date;
alter table public.assets add column if not exists acquired_value numeric(14,2);
alter table public.assets add column if not exists sold_at date;
alter table public.assets add column if not exists sold_value numeric(14,2);

-- Bens: veículo ligado à tabela FIPE (o app atualiza o valor uma vez por mês, quando sai a tabela nova)
alter table public.assets add column if not exists fipe_type text;      -- cars | motorcycles | trucks
alter table public.assets add column if not exists fipe_brand text;
alter table public.assets add column if not exists fipe_model text;
alter table public.assets add column if not exists fipe_year text;      -- ex.: 2016-1 (ano-combustível)
alter table public.assets add column if not exists fipe_code text;      -- código FIPE (ex.: 014095-4)
alter table public.assets add column if not exists fipe_label text;     -- "Honda Civic Sedan EXL 2.0 · 2016 Gasolina"
alter table public.assets add column if not exists fipe_ref text;       -- mês da última tabela usada (ex.: novembro de 2026)
alter table notification_settings add column if not exists alert_fipe boolean not null default false;

-- Bens: documentos (CRLV, escritura, apólice…) no Google Drive: pasta raiz dos comprovantes / Patrimônio / Bens
create table if not exists public.asset_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  asset_id uuid not null references public.assets(id) on delete cascade,
  title text not null,                 -- nome do documento digitado (ex.: CRLV 2026)
  drive_file_id text not null,
  name text, mime text, size integer, web_link text,
  source text not null default 'upload',
  created_at timestamptz not null default now()
);
create index if not exists asset_documents_asset on public.asset_documents (user_id, asset_id);
alter table public.asset_documents enable row level security;
drop policy if exists "own asset_documents" on public.asset_documents;
create policy "own asset_documents" on public.asset_documents for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Bens: imóvel/terreno com área e valor do m² na região (valor estimado = área × m², informado pelo usuário)
alter table public.assets add column if not exists area_m2 numeric(12,2);
alter table public.assets add column if not exists price_m2 numeric(12,2);
