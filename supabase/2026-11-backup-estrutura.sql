-- FinançasPro — estrutura do banco no backup do Google Drive
-- Cria a função que gera o script da estrutura (schema public, sem dados). Só o servidor (service_role) pode chamá-la.
-- Pode rodar mais de uma vez.
create or replace function public.backup_schema_ddl()
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  out text := '';
  r record;
  cols text;
  cons text;
  roles text;
  cmd text;
begin
  out := out || '-- FinançasPro — estrutura do banco (schema public), gerada em ' || to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') || E'\n'
             || E'-- Rodar num projeto Supabase novo (SQL Editor) antes de restaurar os dados.\n'
             || E'SET check_function_bodies = false;\n\n';

  -- Sequências
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'S'
             and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'i')   -- identidade é recriada pela própria coluna
           order by c.relname loop
    out := out || format(E'CREATE SEQUENCE IF NOT EXISTS public.%I;\n', r.relname);
  end loop;
  out := out || E'\n';

  -- Funções (antes das tabelas; o corpo não é validado por causa do check_function_bodies)
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind in ('f', 'p')
             and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
           order by p.proname loop
    out := out || pg_get_functiondef(r.oid) || E';\n\n';
  end loop;

  -- Tabelas (colunas, chave primária, únicas e checks)
  for r in select c.oid, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p') order by c.relname loop
    select string_agg(format('  %I %s%s%s', a.attname, format_type(a.atttypid, a.atttypmod),
             case when a.attidentity in ('a', 'd') then ' GENERATED ' || case a.attidentity when 'a' then 'ALWAYS' else 'BY DEFAULT' end || ' AS IDENTITY'
                  when a.attgenerated = 's' then ' GENERATED ALWAYS AS (' || pg_get_expr(d.adbin, d.adrelid) || ') STORED'
                  when d.adbin is not null then ' DEFAULT ' || pg_get_expr(d.adbin, d.adrelid) else '' end,
             case when a.attnotnull then ' NOT NULL' else '' end), E',\n' order by a.attnum)
      into cols
      from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
     where a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped;
    select string_agg(format('  CONSTRAINT %I %s', conname, pg_get_constraintdef(oid)), E',\n' order by contype, conname)
      into cons from pg_constraint where conrelid = r.oid and contype in ('p', 'u', 'c', 'x');
    out := out || format(E'CREATE TABLE public.%I (\n%s%s\n);\n\n', r.relname, coalesce(cols, ''), case when cons is not null then E',\n' || cons else '' end);
  end loop;

  -- Chaves estrangeiras (depois de todas as tabelas)
  for r in select c.relname, k.conname, pg_get_constraintdef(k.oid) def from pg_constraint k join pg_class c on c.oid = k.conrelid
           join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and k.contype = 'f' order by c.relname, k.conname loop
    out := out || format(E'ALTER TABLE ONLY public.%I ADD CONSTRAINT %I %s;\n', r.relname, r.conname, r.def);
  end loop;
  out := out || E'\n';

  -- Índices (os que não vêm de constraints)
  for r in select pg_get_indexdef(i.indexrelid) def from pg_index i join pg_class c on c.oid = i.indrelid join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and not exists (select 1 from pg_constraint k where k.conindid = i.indexrelid)
           order by c.relname loop
    out := out || r.def || E';\n';
  end loop;
  out := out || E'\n';

  -- Visões (na ordem de criação)
  for r in select c.oid, c.relname, c.relkind, c.reloptions from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('v', 'm') order by c.oid loop
    out := out || format(E'CREATE %s public.%I%s AS\n%s\n', case when r.relkind = 'm' then 'MATERIALIZED VIEW' else 'OR REPLACE VIEW' end, r.relname,
             case when r.reloptions is not null then ' WITH (' || array_to_string(r.reloptions, ', ') || ')' else '' end,
             pg_get_viewdef(r.oid, true));
    out := out || E'\n';
  end loop;

  -- Gatilhos de tabelas do public e gatilhos que chamam funções do public (ex.: criação do perfil em auth.users)
  for r in select pg_get_triggerdef(t.oid) def from pg_trigger t
           join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
           join pg_proc p on p.oid = t.tgfoid join pg_namespace pn on pn.oid = p.pronamespace
           where not t.tgisinternal and (n.nspname = 'public' or pn.nspname = 'public') order by c.relname, t.tgname loop
    out := out || r.def || E';\n';
  end loop;
  out := out || E'\n';

  -- Segurança por linha (RLS) e políticas
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relrowsecurity order by c.relname loop
    out := out || format(E'ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;\n', r.relname);
  end loop;
  for r in select pol.*, c.relname from pg_policy pol join pg_class c on c.oid = pol.polrelid join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' order by c.relname, pol.polname loop
    select case when r.polroles = '{0}' then 'public' else string_agg(quote_ident(rolname), ', ') end into roles from pg_roles where oid = any (r.polroles);
    cmd := case r.polcmd when 'r' then 'SELECT' when 'a' then 'INSERT' when 'w' then 'UPDATE' when 'd' then 'DELETE' else 'ALL' end;
    out := out || format(E'CREATE POLICY %I ON public.%I AS %s FOR %s TO %s%s%s;\n', r.polname, r.relname,
             case when r.polpermissive then 'PERMISSIVE' else 'RESTRICTIVE' end, cmd, coalesce(roles, 'public'),
             case when r.polqual is not null then ' USING (' || pg_get_expr(r.polqual, r.polrelid) || ')' else '' end,
             case when r.polwithcheck is not null then ' WITH CHECK (' || pg_get_expr(r.polwithcheck, r.polrelid) || ')' else '' end);
  end loop;

  return out;
end
$fn$;

revoke all on function public.backup_schema_ddl() from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function public.backup_schema_ddl() from anon, authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function public.backup_schema_ddl() to service_role'; end if;
end $$;
