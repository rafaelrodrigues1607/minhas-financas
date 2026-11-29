-- Lista de empregadores editável em Configurações (aditivo)
alter table public.user_profiles add column if not exists employers text[];
