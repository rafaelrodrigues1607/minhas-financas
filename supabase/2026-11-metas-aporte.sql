-- Meta ligada ao seu aporte mensal (lançamento recorrente de investimento).
alter table financial_goals add column if not exists recurring_rule_id uuid references recurring_rules(id) on delete set null;
