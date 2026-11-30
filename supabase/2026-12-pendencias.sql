-- Pendências (Notificações → Pendências): resumo diário do que vale resolver no app.
-- Liga/desliga o resumo, quais tipos entram e o valor mínimo para cobrar comprovante.
alter table notification_settings add column if not exists alert_pending boolean not null default true;
alter table notification_settings add column if not exists pending_prefs jsonb;   -- { off: [tipos desligados], receiptMin: 100 }

-- Pendências dispensadas ("não precisa"): somem da lista e do resumo
create table if not exists public.pending_dismissals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  key text not null,                      -- ex.: receipt:<id da transação>
  created_at timestamptz not null default now(),
  unique (user_id, key)
);
alter table public.pending_dismissals enable row level security;
drop policy if exists "own pending_dismissals" on public.pending_dismissals;
create policy "own pending_dismissals" on public.pending_dismissals for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
