-- Aviso no último dia do mês, pela manhã: vencimentos do mês seguinte + resumo do que já está planejado.
alter table notification_settings add column if not exists alert_month_summary boolean not null default true;
