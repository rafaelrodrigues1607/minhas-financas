-- PDF da fatura do cartão guardado no Google Drive: pasta raiz / Cartões / <cartão> / <ano> / "Fatura 12 - Dezembro 2026.pdf"
-- Uma fatura por cartão e mês; importar de novo troca o arquivo (o anterior vai para a lixeira do Drive).
create table if not exists public.card_invoice_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  card_id uuid not null references public.credit_cards(id) on delete cascade,
  year smallint not null,
  month smallint not null,
  drive_file_id text not null,
  name text, mime text, size integer, web_link text,
  created_at timestamptz not null default now(),
  unique (user_id, card_id, year, month)
);
alter table public.card_invoice_files enable row level security;
drop policy if exists "own card_invoice_files" on public.card_invoice_files;
create policy "own card_invoice_files" on public.card_invoice_files for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
