-- PDF dos extratos de investimentos importados: guardado no Google Drive em raiz / Patrimônio / Investimentos.
-- Só acrescenta colunas em invest_statements. Pode rodar de novo sem problema.
alter table public.invest_statements add column if not exists drive_file_id text;
alter table public.invest_statements add column if not exists file_name text;
alter table public.invest_statements add column if not exists web_link text;
