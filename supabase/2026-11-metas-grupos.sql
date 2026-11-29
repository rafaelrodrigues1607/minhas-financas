-- Meta ligada a várias aplicações e/ou a grupos inteiros (ex.: todas as previdências).
alter table financial_goals add column if not exists investment_sources jsonb;
