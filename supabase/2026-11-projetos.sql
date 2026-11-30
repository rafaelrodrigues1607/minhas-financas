-- Projetos (viagem, reforma, evento…): orçamento por itens e, se quiser, uma meta "filha" para juntar o dinheiro. Aditivo.
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  kind text not null default 'viagem',
  start_date date,
  end_date date,
  status text not null default 'active',
  goal_id uuid references public.financial_goals(id) on delete set null,
  notes text,
  created_at timestamptz not null default now()
);
-- cada meta pertence a no máximo um projeto
create unique index if not exists projects_goal_unique on public.projects (goal_id) where goal_id is not null;
create index if not exists projects_user on public.projects (user_id, created_at desc);
alter table public.projects enable row level security;
drop policy if exists "own projects" on public.projects;
create policy "own projects" on public.projects for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table if not exists public.project_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null,
  planned numeric(12,2) not null default 0,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists project_items_project on public.project_items (project_id, sort_order);
alter table public.project_items enable row level security;
drop policy if exists "own project_items" on public.project_items;
create policy "own project_items" on public.project_items for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Parte 2: gastos e compras do cartão marcados em um item do projeto (planejado × gasto)
alter table transactions add column if not exists project_item_id uuid references public.project_items(id) on delete set null;
alter table card_invoice_items add column if not exists project_item_id uuid references public.project_items(id) on delete set null;
create index if not exists transactions_project_item on transactions (project_item_id) where project_item_id is not null;
create index if not exists card_invoice_items_project_item on card_invoice_items (project_item_id) where project_item_id is not null;
