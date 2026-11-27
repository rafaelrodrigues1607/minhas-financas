-- FinançasPro — avisos de vencimento das faturas de cartão
-- Rodar uma vez no SQL Editor do Supabase. Pode ser executado de novo sem problema.
alter table notification_settings add column if not exists alert_cards boolean not null default true;
alter table notification_settings add column if not exists card_alert_days smallint not null default 3;
