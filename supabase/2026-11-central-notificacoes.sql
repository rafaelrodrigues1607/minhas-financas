-- Central de notificações: histórico de cada aviso, textos editáveis e novas opções por tipo. Aditivo.
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null,
  tag text not null,
  title text not null,
  body text,
  target jsonb,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create unique index if not exists notifications_user_tag on public.notifications (user_id, tag);
create index if not exists notifications_user_created on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;
drop policy if exists "own notifications" on public.notifications;
create policy "own notifications" on public.notifications for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table notification_settings add column if not exists templates jsonb;
alter table notification_settings add column if not exists due_days smallint not null default 1;
alter table notification_settings add column if not exists alert_card_import boolean not null default true;
alter table notification_settings add column if not exists alert_budget boolean not null default true;
alter table notification_settings add column if not exists budget_warn_pct smallint not null default 80;
alter table notification_settings add column if not exists alert_backup boolean not null default true;
