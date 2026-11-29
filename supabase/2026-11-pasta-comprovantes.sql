-- Pasta raiz dos comprovantes no Google Drive, guardada pelo ID (pode ser movida ou renomeada no Drive sem quebrar nada).
alter table public.user_profiles add column if not exists attachments_root_id text;
alter table public.user_profiles add column if not exists attachments_root_name text;
