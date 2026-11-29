-- Comprovantes das transações (os arquivos ficam no Google Drive; aqui só a ligação). Aditivo.
create table if not exists public.transaction_attachments (id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade, transaction_id text not null, drive_file_id text not null, name text, mime text, size integer, web_link text, source text not null default 'upload', created_at timestamptz not null default now());

create index if not exists transaction_attachments_tx on public.transaction_attachments (user_id, transaction_id);

alter table public.transaction_attachments enable row level security;

drop policy if exists "own transaction_attachments" on public.transaction_attachments;

create policy "own transaction_attachments" on public.transaction_attachments for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
