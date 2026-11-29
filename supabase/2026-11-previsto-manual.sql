-- Previsto da fatura do cartão: manual (digitado) × estimado (parcelas + assinaturas).
-- Com amount_manual = true, a estimativa não sobrescreve o valor; ao importar a fatura volta para false.
alter table transactions add column if not exists amount_manual boolean not null default false;
