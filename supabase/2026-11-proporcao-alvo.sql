-- Proporção alvo da carteira por classe (Tesouro, Renda Fixa, Renda Variável, Previdência…), em %.
alter table public.user_profiles add column if not exists invest_targets jsonb;
