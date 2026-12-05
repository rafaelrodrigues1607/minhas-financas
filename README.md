# FinançasPro 💰

Aplicativo de finanças pessoais: lançamentos do mês, faturas de cartão lidas por IA, orçamento, metas e projetos, patrimônio (investimentos e bens), contracheques, notificações e backup no Google Drive.

Funciona no navegador como **PWA** (instalável no celular) e como **app Android** (APK gerado automaticamente).

**Acesso:** https://minhas-financas-wine-sigma.vercel.app

---

## Funcionalidades

O app tem dois visuais: o **novo** (abas embaixo, cards, ícones de categoria) e o **clássico**. A troca fica em Configurações → Aparência e vale por aparelho. As funções novas entram no visual novo.

### 🏠 Início (Visão geral)
- **Resumo do mês em frases** (montado pelo app, sem custo): quanto já foi pago, o que falta, contas atrasadas, comparação com o mês anterior, meta de investimento e sobra prevista
- **✨ Analisar com IA** (opcional): análise com dicas, guardada por mês
- **Quanto sobra no fim do mês**, disponível agora, receitas/despesas/investido com metas e barra de despesas pagas × mês decorrido
- **Próximos vencimentos** com botão **Pagar**, **para onde foi o dinheiro** (categorias com variação) e **destaques** automáticos
- **Personalizar**: ordem e visibilidade das seções

### 💸 Transações
- Receitas, despesas e investimentos por mês, agrupados por tipo, com resumo no topo e **seletor de mês** (setas e grade)
- **Recorrentes e parcelados** (todo mês, N vezes ou até uma data), com edição "só este mês" ou "este e os próximos"
- **⏩ Adiantar pagamento**: a despesa entra no saldo de um mês anterior e continua vencendo no mês original
- **Comprovantes** anexados ao lançamento, guardados no Google Drive
- Receitas por **empregador** e **grupos da renda**; valor **previsto** manual
- Linha de fatura de cada cartão cadastrado, **busca**, ordem manual, filtros e **Exportar** (CSV)

### 💳 Cartões e faturas
- Cadastro de cartões (fechamento, vencimento, limite, logo do banco)
- **Importação da fatura em PDF** lida por IA (inclusive PDF com senha), conferida pelos totais impressos antes de salvar; o PDF fica guardado no Drive
- Categorias sugeridas por regras aprendidas, parcelas futuras previstas e aviso de fatura não importada
- **🔁 Assinaturas reconhecidas automaticamente** (sem IA), com aviso de preço novo e das que não vieram

### 📊 Orçamento
- Limite por categoria (todo mês ou só um mês), com acompanhamento no Início e em Transações
- Aviso no sininho e por push quando a categoria se aproxima ou passa do limite

### 🎯 Planejamento
- **Metas** com valor alvo, prazo, aporte mensal e ligação com investimentos ou grupos
- **Projetos** com itens; gastos e compras do cartão podem ser marcados nos itens

### 🏦 Patrimônio
**Investimentos**
- **Extratos do Inter** (posição, movimentações e conta corrente): um só botão **Importar extrato** aceita PDF, imagem ou CSV; a IA lê e o app confere pelos totais antes de salvar, sem duplicar períodos
- O último documento de cada tipo fica guardado no Drive (*Patrimônio › Investimentos*)
- **Carteira** por classe → ativo → aplicação, atualizada pelas movimentações posteriores à posição
- **Rendimentos**: ganho por investimento, rendimento por mês e **proventos** de renda variável (dividendos, JCP, rendimentos de FII) ligados ao ativo
- **Proporção alvo** por classe e sugestão de **distribuição do aporte** (sem vender nada)
- Conferência dos aportes do extrato × lançamentos de investimento em Transações

**Bens**
- Imóveis e veículos com financiamento, custos recorrentes (ligados a transações) e anuais, documentos e histórico do valor
- **Tabela FIPE** atualizada todo mês, com aviso de variação
- Avisos de **IPVA/IPTU** e outros custos anuais

### 🧾 Salário e IR
- **Contracheques** em PDF lidos por IA, com detalhe de proventos e descontos e atalho a partir da receita

### 📈 Relatórios
- Anual, por categoria, por grupo e **projeção** (sobra por mês e saldo acumulado)
- **Onde economizar**: simulação marcando o que cortar ou reduzir

### 🔔 Notificações
- **Central de notificações** com histórico: tocar leva à função e marca como lida
- **Push** diário (Web Push com VAPID, por aparelho): vencimentos, faturas, orçamento, bens e falha de backup
- **Pendências**: resumo diário às 8h do que falta fazer, com regras configuráveis
- Modelos de texto com campos e prévia, em Notificações → Configurar

### ⚙️ Configurações
- Seções em sanfona (uma aberta por vez): Conta, Aparência, Finanças, Notificações, Dados e Google Drive, Planos gratuitos, Sobre o app
- **Bloqueio por digital** (WebAuthn no PWA, biometria nativa no APK), tema claro/escuro seguindo o celular
- **Nome e logo do app** personalizáveis; ordem das abas e das telas
- **Modelo da IA** e uso do mês; uso dos planos gratuitos do Supabase e da Vercel
- **Excluir conta** (apaga dados e login)

### 🔌 Open Finance
- Área separada de **conferência**: o que vem do banco (Pluggy, só leitura) é comparado com o que já está no app
- Conta corrente, faturas de cartão e investimentos com abas Novas / Já no app / Ignoradas / Enviadas
- Nada entra no app sem ser enviado; as tabelas do app não dependem da integração

### ☁️ Backup
- **Backup automático diário no Google Drive** (pasta *FinançasPro Backups*, últimos 30), com aviso se falhar
- **Baixar meus dados** (JSON) e **estrutura do banco** (`.sql`, sem dados) salva junto com cada backup
- Restauração: `scripts/restore-backup.mjs` · passo a passo em [docs/BACKUP.md](docs/BACKUP.md)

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
- **IA só onde precisa**: leitura de PDFs (faturas, extratos, contracheques) e a análise opcional do mês. Resumo, destaques, conferências e assinaturas são calculados no app. Uso registrado em `ai_usage`, com limite mensal (`AI_MONTHLY_LIMIT`)
- **Desempenho**: consultas independentes em paralelo, id do mês guardado em memória, meses vizinhos adiantados em segundo plano e última visão de cada mês guardada no aparelho
- **Scripts SQL só acrescentam** (não alteram nem apagam estrutura existente) e podem ser executados mais de uma vez

---

## Estrutura

```
minhas-financas/
├── src/
│   ├── components/        # Telas do visual clássico
│   ├── novo/              # Telas do visual novo (Dashboard, Transactions, Cards, Budget,
│   │                      # Planning, Patrimony, Rendimentos, Payslips, Reports, Notifications, Settings…)
│   └── lib/               # Regras: overview, recurring, advance, cards, invoice, subscriptions, budget,
│                          # invest, proventos, rebalance, assets, fipe, projects, payslips, pending,
│                          # projection, savings, notifCenter, biolock, backup, supabase, theme, format
├── api/
│   ├── invoices/parse.js  # Leitura da fatura (IA)
│   ├── invest/parse.js    # Leitura de extratos de investimentos e conta corrente (IA)
│   ├── overview/analyze.js# Análise do mês (IA)
│   ├── attachments.js     # Comprovantes, faturas e extratos no Google Drive
│   ├── backup.js          # Google Drive: conectar, backup agora, desconectar
│   ├── account.js         # Excluir conta
│   ├── openfinance.js     # Open Finance via Pluggy (só leitura, para conferência)
│   ├── push/              # Inscrição e teste de notificações
│   ├── cron/notify.js     # Envio diário: backup, avisos, orçamento, bens/FIPE e pendências
│   └── _lib/              # IA, alertas, FIPE, uso e resumo do mês
├── supabase/              # Scripts SQL das funcionalidades
├── scripts/               # restore-backup.mjs, proventos-inter.mjs
├── docs/                  # BACKUP.md
├── android-config/        # Configuração do app Android
├── .github/workflows/     # Build e publicação do APK
├── vercel.json            # Build, rotas e cron
└── vite.config.js
```

---

## Banco de dados (Supabase)

Todas as tabelas têm RLS: cada usuário só acessa os próprios dados.

| Tabela | Uso |
|---|---|
| `transactions`, `monthly_periods`, `monthly_balance` | Lançamentos, meses e totais de cada mês |
| `categories`, `user_profiles` | Categorias, perfil, metas percentuais, nome/logo do app e modelo da IA |
| `recurring_rules` | Recorrentes e parcelados |
| `transaction_attachments` | Comprovantes (arquivos no Drive) |
| `credit_cards`, `card_invoice_items`, `card_invoice_files`, `category_rules`, `subscription_overrides` | Cartões, faturas, PDFs, regras de categoria e assinaturas |
| `category_budgets`, `budget_alerts_sent` | Orçamento e avisos já enviados |
| `financial_goals`, `projects`, `project_items` | Metas e projetos |
| `investments`, `invest_statements`, `invest_movements`, `invest_positions`, `invest_income` | Investimentos, extratos importados e proventos |
| `assets`, `asset_costs`, `asset_values`, `asset_documents` | Bens, custos, histórico do valor e documentos |
| `payslips` | Contracheques |
| `notifications`, `notification_settings`, `push_subscriptions`, `pending_dismissals` | Central de notificações, preferências, aparelhos e pendências dispensadas |
| `ai_usage`, `app_usage_monthly`, `app_status` | Uso da IA e dos planos gratuitos |
| `backup_settings`, `backup_tokens` | Backup no Drive (a chave só o servidor lê) |

Scripts em `supabase/`: executar no SQL Editor **na ordem das datas** do nome do arquivo (`2026-11-…` e depois `2026-12-…`). Eles só acrescentam estrutura e podem ser executados mais de uma vez.

A estrutura completa vai para o Google Drive a cada backup (`financaspro-estrutura-….sql`), gerada pela função `backup_schema_ddl()`.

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
| `FIPE_TOKEN` | Opcional: aumenta o limite de consultas à tabela FIPE |
| `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET`, `PLUGGY_ITEM_IDS` | Opcional: Open Finance via Meu Pluggy (só leitura) |
| `OPENFINANCE_USER_EMAIL` | Conta do app que pode ver os dados do Open Finance |
| `SENTRY_DSN` | Opcional |

---

## Deploy

- **Web**: cada push na `main` gera deploy automático na Vercel
- **Android**: cada push na `main` gera o APK no GitHub Actions e publica na última release
- **Cron**: `/api/cron/notify` todo dia às 08:00 (horário de Brasília): backup no Drive (dados + estrutura), avisos de vencimento, orçamento, bens/FIPE e resumo de pendências

## Desenvolvimento local

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # gera a pasta www/
```

---

## Instalar no celular

- **Android**: baixe o APK em [releases/latest/FinancasPro.apk](https://github.com/rafaelrodrigues1607/minhas-financas/releases/latest/download/FinancasPro.apk), ou no Chrome use ⋮ → "Instalar app"
- **iPhone**: no Safari, compartilhar ⬆ → "Adicionar à Tela de Início"
