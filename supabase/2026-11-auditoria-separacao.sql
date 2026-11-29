-- Auditoria da separação entre usuários (só leitura). Rode e confira: toda tabela (r) deve ter rls_ligado = true
-- e pelo menos 1 política; visão (v) deve ter security_invoker = true para respeitar as regras das tabelas.
select c.relname as tabela,
       case c.relkind when 'r' then 'tabela' when 'v' then 'visão' when 'm' then 'visão materializada' end as tipo,
       c.relrowsecurity as rls_ligado,
       (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as politicas,
       coalesce((select 'security_invoker=true' = any(c.reloptions)), false) as security_invoker
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'v', 'm')
order by tipo, tabela;
