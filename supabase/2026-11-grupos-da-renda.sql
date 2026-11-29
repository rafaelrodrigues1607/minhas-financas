-- Grupos da renda (Essencial, Objetivos, Aposentadoria, Livre, Educação). Aditivo.
alter table public.categories add column if not exists income_group text;
alter table public.user_profiles add column if not exists income_targets jsonb;
