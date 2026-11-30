-- Uso do plano gratuito do Supabase (Configurações → Plano gratuito): espaço total do banco, usuários,
-- tráfego medido pelo app (respostas do banco ao app e às rotinas do servidor) e a última execução do envio diário.
create table if not exists public.app_usage_monthly (
  month text primary key,                     -- AAAA-MM (horário de Brasília)
  egress_bytes bigint not null default 0,
  created_at timestamptz not null default now(),   -- quando a medição do mês começou
  updated_at timestamptz not null default now()
);
alter table public.app_usage_monthly add column if not exists created_at timestamptz not null default now();
alter table public.app_usage_monthly enable row level security;   -- sem políticas: só pelas funções abaixo

create table if not exists public.app_status (
  key text primary key,                       -- 'cron' = envio diário das 8h
  at timestamptz not null default now(),
  info jsonb
);
alter table public.app_status enable row level security;

-- Números do projeto inteiro (só totais, nenhum dado de outra pessoa)
create or replace function public.app_usage() returns json
language sql security definer set search_path = public, auth as $$
  select json_build_object(
    'db_bytes', pg_database_size(current_database()),
    'users_total', (select count(*) from auth.users),
    'users_active_30d', (select count(distinct u.id) from auth.users u
                          where u.last_sign_in_at > now() - interval '30 days'
                             or exists (select 1 from auth.sessions s where s.user_id = u.id and coalesce(s.updated_at, s.created_at) > now() - interval '30 days')),
    'last_cron_at', (select at from public.app_status where key = 'cron'),
    'last_cron_info', (select info from public.app_status where key = 'cron'),
    'egress_month', coalesce((select egress_bytes from public.app_usage_monthly where month = to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM')), 0),
    'egress_total', coalesce((select sum(egress_bytes) from public.app_usage_monthly), 0),
    'egress_since', (select min(created_at) from public.app_usage_monthly)
  );
$$;
revoke all on function public.app_usage() from public, anon;
grant execute on function public.app_usage() to authenticated, service_role;

-- Soma o tráfego medido (limite de 50 MB por envio, para um erro não inflar o total)
create or replace function public.app_add_egress(bytes bigint) returns void
language sql security definer set search_path = public as $$
  insert into public.app_usage_monthly (month, egress_bytes)
  values (to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM'), greatest(0, least(bytes, 50000000)))
  on conflict (month) do update set egress_bytes = public.app_usage_monthly.egress_bytes + excluded.egress_bytes, updated_at = now();
$$;
revoke all on function public.app_add_egress(bigint) from public, anon;
grant execute on function public.app_add_egress(bigint) to authenticated, service_role;

-- Avisos dos planos gratuitos na central de notificações (ligado por padrão)
alter table notification_settings add column if not exists alert_plan boolean not null default true;
