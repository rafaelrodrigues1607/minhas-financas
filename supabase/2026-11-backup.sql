-- FinançasPro — backup automático no Google Drive
-- Só acrescenta tabelas novas. Pode rodar mais de uma vez.

-- Situação do backup de cada usuário (o app lê para mostrar "Último backup: …")
create table if not exists backup_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  provider text not null default 'google_drive',
  connected boolean not null default false,
  account_email text,
  folder_id text,
  last_backup_at timestamptz,
  last_status text,            -- 'ok' | 'erro'
  last_error text,
  last_file_name text,
  last_file_link text,
  updated_at timestamptz not null default now()
);
alter table backup_settings enable row level security;
drop policy if exists "own backup_settings" on backup_settings;
create policy "own backup_settings" on backup_settings for select using (auth.uid() = user_id);

-- Chave de acesso ao Google Drive: só o servidor lê e grava (sem políticas = o app não enxerga)
create table if not exists backup_tokens (
  user_id uuid primary key references auth.users(id) on delete cascade,
  refresh_token text not null,
  updated_at timestamptz not null default now()
);
alter table backup_tokens enable row level security;
