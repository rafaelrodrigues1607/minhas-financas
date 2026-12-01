-- Configurações → modelo da IA (leitura de fatura, de extrato e análise do mês): Haiku 5.5 (padrão), Sonnet 5.5 ou Opus 5.5
alter table public.user_profiles add column if not exists ai_model text;
