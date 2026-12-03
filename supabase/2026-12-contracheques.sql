-- Contracheques (Relatórios → Salário e IR): o que a IA leu de cada contracheque, ligado à receita do mês.
-- O PDF fica como comprovante da receita (transaction_attachments), no Drive em Transações/Comprovantes/ano/mês/Receitas.
-- year/month = mês do pagamento (o mesmo da receita); ref_year/ref_month = competência impressa no contracheque.
create table if not exists public.payslips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('salario', 'decimo1', 'decimo2', 'plr', 'ferias', 'outro')),
  year smallint not null,
  month smallint not null,
  ref_year smallint,
  ref_month smallint,
  pay_date date,
  employer text,
  gross numeric(12,2) not null default 0,
  deductions numeric(12,2) not null default 0,
  net numeric(12,2) not null default 0,
  inss numeric(12,2),
  irrf numeric(12,2),
  has_vacation boolean not null default false,
  lines jsonb not null default '[]'::jsonb,
  transaction_id text,
  attachment_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists payslips_user_year on public.payslips (user_id, year);
create index if not exists payslips_user_tx on public.payslips (user_id, transaction_id);
alter table public.payslips enable row level security;
drop policy if exists "own payslips" on public.payslips;
create policy "own payslips" on public.payslips for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
