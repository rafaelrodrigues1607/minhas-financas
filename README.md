# FinançasPro 💰

Aplicativo de finanças pessoais: lançamentos do mês, faturas de cartão lidas por IA, recorrentes, investimentos importados dos extratos do banco e uma visão geral com resumo em linguagem natural.

Funciona no navegador como **PWA** (instalável no celular) e como **app Android** (APK gerado automaticamente).

**Acesso:** https://minhas-financas-wine-sigma.vercel.app

---

## Funcionalidades

### 🏠 Visão geral
- Saudação e **resumo do mês em frases** (montado pelo app, sem custo): quanto já foi pago, o que falta, contas atrasadas, comparação com o mês anterior, meta de investimento e sobra prevista
- **✨ Analisar com IA** (opcional): análise mais completa com dicas, guardada por mês e recolhida em "Ver análise da IA"
- **Quanto sobra no fim do mês**, disponível agora, receitas/despesas/investido com metas e barra de despesas pagas × mês decorrido
- **Próximos vencimentos (7 dias)** com botão **Pagar** e aviso de fatura não importada
- **Para onde foi o dinheiro**: principais categorias com variação contra o mês anterior (faturas importadas entram pelas categorias das compras)
- **Destaques** automáticos (maior gasto, meses seguidos no azul, recorrentes)
- **Personalizar**: ordem e visibilidade das seções

### 💸 Transações
- Receitas, despesas e investimentos por mês, agrupados por tipo, com resumo no topo
- Lista no celular com valores alinhados à direita, **vencimento em negrito** e botão **Pagar**; tocar abre o detalhe (Pagar, Editar, Excluir)
- **Recorrentes e parcelados** (todo mês, N vezes ou até uma data), com edição "só este mês" ou "este e os próximos"
- **⏩ Adiantar pagamento**: a despesa entra no saldo de um mês anterior e continua vencendo no mês original; o mês do vencimento mostra "Vencem neste mês, mas foram adiantadas" com **Trazer de volta**
- Cada **cartão cadastrado** tem sua linha de fatura no mês, com nome e vencimento vindos de Cartões; no detalhe aparecem **fechamento** e **melhor dia de compra**
- Ordem manual (arrastar), filtros e **Exportar** planilha (CSV para Excel/Google Planilhas)

### 💳 Cartões e faturas
- Cadastro de cartões (fechamento, vencimento, limite)
- **Importação da fatura em PDF** (ou texto colado, para PDFs com senha) lida por IA, com conferência pelos totais impressos antes de salvar e barra de progresso
- Categorias sugeridas por regras aprendidas com as compras anteriores
- Parcelas futuras previstas nas faturas seguintes
- Aviso em vermelho para faturas não importadas (inclusive meses futuros)
- **🔁 Assinaturas reconhecidas automaticamente** (sem IA): mesma cobrança uma vez por mês, valor e dia parecidos; aviso de preço novo e das que não vieram na fatura

### 📈 Investimentos
- **Extratos do Inter** (movimentações e posição): importação mensal do PDF por IA, conferida pelos totais do extrato, sem duplicar períodos sobrepostos
- Período ideal do próximo extrato, patrimônio, rendimento do período e do histórico
- Carteira agrupada por classe → ativo → cada aplicação
- Conferência **aportes do extrato × lançamentos de investimento em Transações**
- Cada ativo do extrato entra no cadastro de investimentos (usado no total da página e nas Metas); investimentos manuais continuam disponíveis
- Preparado para outros bancos no futuro (campo `institution`)

### 🎯 Metas e 📊 Relatórios
- Metas com valor alvo e prazo, que podem ser ligadas a um investimento
- Relatório anual de receitas, despesas, investimentos e saldo por mês

### 🔔 Avisos e segurança
- **Sininho** com contas atrasadas, vencendo hoje/amanhã e faturas a importar
- **Notificações push** diárias de vencimento (Web Push com VAPID, por aparelho)
- **Bloqueio por digital** (WebAuthn no PWA, biometria nativa no APK)
- Tema claro e escuro

### ☁️ Backup
- **Backup automático diário no Google Drive** do usuário (pasta *FinançasPro Backups*, últimos 30), com aviso se falhar
- **Baixar meus dados** em Configurações (cópia manual em JSON)
- **Estrutura do banco versionada** em `supabase/schema.sql` (sem dados), atualizada pelo GitHub Actions
- Script de restauração: `scripts/restore-backup.mjs` · passo a passo em [docs/BACKUP.md](docs/BACKUP.md)

---

## Tecnologias

| Camada | Tecnologia |
|---|---|
| Frontend | React 18 + Vite |
| App Android | Capacitor 6 (APK gerado no GitHub Actions) |
| Banco e login | Supabase (PostgreSQL + Auth, com RLS) |
| Servidor | Funções serverless da Vercel (`/api`) e cron diário |
| IA | Claude Haiku (Anthropic) com saída estruturada (JSON Schema) |
| Notificações | Web Push (VAPID) |
| Monitoramento | Sentry (opcional) |

### Decisões técnicas
- **RLS em todas as tabelas**: cada usuário só acessa os próprios dados (`auth.uid() = user_id`)
- **IA só onde precisa**: leitura de PDFs e a análise opcional do mês. Resumo, destaques, conferências e assinaturas são calculados no app. Uso registrado em `ai_usage`, com limite mensal (`AI_MONTHLY_LIMIT`)
- **Desempenho**: consultas independentes em paralelo, id do mês guardado em memória, meses vizinhos adiantados em segundo plano e última visão de cada mês guardada no aparelho
- **Scripts SQL só acrescentam** (não alteram nem apagam estrutura existente) e podem ser executados mais de uma vez

---

## Estrutura

```
minhas-financas/
├── src/
│   ├── components/        # Telas: Dashboard (Visão geral), Transactions, Cards, InvoiceView,
│   │                      # Investments, BankInvestments, Goals, Reports, Settings, NotificationBell…
│   └── lib/               # Regras: overview, recurring, advance, cards, invoice, subscriptions,
│                          # invest, notifications, biolock, supabase, theme, format
├── api/
│   ├── invoices/parse.js  # Leitura da fatura (IA)
│   ├── invest/parse.js    # Leitura do extrato de investimentos (IA)
│   ├── overview/analyze.js# Análise do mês (IA)
│   ├── push/              # Inscrição e teste de notificações
│   ├── backup.js          # Google Drive: conectar, backup agora, desconectar
│   ├── cron/notify.js     # Backup diário e avisos de vencimento
│   └── _lib/              # IA (ai.js) e alertas (alerts.js)
├── supabase/              # Scripts SQL das funcionalidades e schema.sql (estrutura)
├── scripts/               # restore-backup.mjs (restauração)
├── docs/                  # BACKUP.md
├── android-config/        # Configuração do app Android
├── .github/workflows/     # Build do APK
├── vercel.json            # Build, rotas e cron
└── vite.config.js
```

---

## Banco de dados (Supabase)

| Tabela | Uso |
|---|---|
| `transactions` | Lançamentos (mês em `period_id`, vencimento em `transaction_date`, cartão, recorrência) |
| `monthly_periods` | Meses do usuário |
| `monthly_balance` | Visão com os totais de cada mês |
| `categories`, `user_profiles` | Categorias e perfil/metas percentuais |
| `credit_cards`, `card_invoice_items`, `category_rules` | Cartões, compras das faturas e regras de categoria |
| `recurring_rules` | Recorrentes e parcelados |
| `notification_settings`, `push_subscriptions` | Avisos e aparelhos inscritos |
| `invest_statements`, `invest_movements`, `invest_positions` | Extratos de investimentos importados |
| `investments`, `financial_goals` | Cadastro de investimentos e metas |
| `ai_usage` | Uso e custo da IA |
| `backup_settings`, `backup_tokens` | Situação do backup no Drive e chave de acesso (só o servidor lê) |

Scripts em `supabase/` (executar no SQL Editor, na ordem das datas):
`2026-11-cartoes-e-faturas.sql`, `2026-11-avisos-faturas.sql`, `2026-11-recorrentes.sql`, `2026-11-investimentos.sql`, `2026-11-backup.sql`.

A estrutura completa (inclusive as tabelas base) fica em `supabase/schema.sql`, gerada pelo workflow *Estrutura do banco* (segredo `SUPABASE_DB_URL` no GitHub).

---

## Variáveis de ambiente (Vercel)

| Variável | Para quê |
|---|---|
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Conexão do app |
| `SUPABASE_SERVICE_ROLE_KEY` | Funções do servidor (só na Vercel, nunca no app) |
| `ANTHROPIC_API_KEY` | Leitura de PDFs e análise do mês |
| `AI_MODEL`, `AI_PROVIDER`, `AI_MONTHLY_LIMIT` | Opcionais (padrão: Claude Haiku, Anthropic, 30 usos/mês) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Notificações push |
| `CRON_SECRET` | Protege o cron de avisos |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Backup no Google Drive (ver [docs/BACKUP.md](docs/BACKUP.md)) |
| `SENTRY_DSN` | Opcional |

---

## Deploy

- **Web**: cada push na `main` gera deploy automático na Vercel
- **Android**: cada push na `main` gera o APK no GitHub Actions (artefato `FinancasPro-debug`)
- **Cron**: `/api/cron/notify` todo dia às 08:00 (horário de Brasília): backup no Drive e avisos de vencimento
- **Estrutura do banco**: workflow semanal que atualiza `supabase/schema.sql` (não gera APK)

## Desenvolvimento local

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # gera a pasta www/
```

---

## Instalar no celular

- **Android**: baixe o APK em *Actions → Build Android APK → FinancasPro-debug*, ou no Chrome use ⋮ → "Instalar app"
- **iPhone**: no Safari, compartilhar ⬆ → "Adicionar à Tela de Início"
