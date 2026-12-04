-- Senha do PDF da fatura (opcional): quem guarda o PDF manualmente em Cartões pode anotar a senha,
-- que aparece junto do arquivo. Fica só na linha do próprio usuário (RLS de card_invoice_files).
alter table public.card_invoice_files add column if not exists pdf_password text;
