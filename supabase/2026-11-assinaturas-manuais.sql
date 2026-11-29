-- Assinaturas marcadas/desmarcadas à mão na fatura (aditivo, pode rodar mais de uma vez).
-- Uma linha por cartão + estabelecimento: is_subscription = true (é assinatura) ou false (não é).
create table if not exists public.subscription_overrides (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  card_id uuid not null references public.credit_cards(id) on delete cascade,
  merchant_key text not null,
  is_subscription boolean not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, card_id, merchant_key)
);
alter table public.subscription_overrides enable row level security;
drop policy if exists "own subscription_overrides" on public.subscription_overrides;
create policy "own subscription_overrides" on public.subscription_overrides
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
