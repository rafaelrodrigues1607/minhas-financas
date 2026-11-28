# Backup e restauração

O FinançasPro protege os dados em três camadas:

| Camada | O que guarda | Onde | Quando |
|---|---|---|---|
| Estrutura do banco | Tabelas, visões, regras de segurança (sem dados) | `supabase/schema.sql` neste repositório | Toda segunda-feira e sob demanda |
| Backup automático | Todos os dados de cada usuário (JSON) | Pasta **FinançasPro Backups** no Google Drive do usuário (últimos 30) | Todo dia às 08:00, junto com os avisos |
| Cópia manual | Os mesmos dados (JSON) | O aparelho de quem baixou | Botão **📥 Baixar meus dados** em Configurações |

---

## 1. Ativar o backup no Google Drive (uma vez só)

### 1.1 Banco
Rode `supabase/2026-11-backup.sql` no SQL Editor do Supabase.

### 1.2 Acesso ao Google (Google Cloud, gratuito)
1. Acesse https://console.cloud.google.com e crie um projeto (ex.: *FinancasPro*).
2. **APIs e serviços → Biblioteca** → procure **Google Drive API** → **Ativar**.
3. **Google Auth Platform** (ou "Tela de permissão OAuth"):
   - **Branding**: nome do app *FinançasPro* e seu e-mail de suporte.
   - **Público (Audience)**: tipo **Externo** e clique em **Publicar app** (status **Em produção**).
     > Importante: em "Teste" o Google desconecta o acesso a cada 7 dias.
     > A permissão usada (`drive.file`, só os arquivos criados pelo app) não exige verificação do Google.
   - **Acesso a dados (Data access)**: adicione o escopo `.../auth/drive.file`.
4. **Clientes → Criar cliente** → tipo **Aplicativo da Web**:
   - **URIs de redirecionamento autorizados**: `https://minhas-financas-wine-sigma.vercel.app/api/google-callback`
   - Copie o **ID do cliente** e a **Chave secreta do cliente**.

### 1.3 Vercel
Em *Settings → Environment Variables*, adicione e faça um novo deploy (Redeploy):

| Variável | Valor |
|---|---|
| `GOOGLE_CLIENT_ID` | ID do cliente |
| `GOOGLE_CLIENT_SECRET` | Chave secreta do cliente |

### 1.4 No app
**Configurações → Backup dos dados → Conectar Google Drive** e autorize.
A conexão vale para a conta (não para o aparelho): basta fazer uma vez, de preferência pelo navegador.
O primeiro backup é feito na hora; depois, todo dia sozinho.

Se um backup falhar, aparece um aviso no celular e o motivo em Configurações.

---

## 2. Estrutura versionada (uma vez só)

1. No Supabase, clique em **Connect** (topo do projeto) → **Session pooler** e copie a string de conexão.
   Troque `[YOUR-PASSWORD]` pela senha do banco (*Project Settings → Database*; dá para redefinir lá).
2. No GitHub: *Settings → Secrets and variables → Actions → New repository secret*
   - Nome: `SUPABASE_DB_URL` · Valor: a string de conexão.
3. *Actions → Estrutura do banco → Run workflow*. O arquivo `supabase/schema.sql` é criado/atualizado.

O arquivo tem só a estrutura (nenhum dado), por isso pode ficar no repositório público.
Essa atualização não gera APK novo.

---

## 3. Restaurar (se precisar)

1. Crie um projeto novo no Supabase (ou use outro PostgreSQL).
2. No SQL Editor, rode `supabase/schema.sql` e depois os scripts `supabase/2026-11-*.sql`.
3. Crie sua conta no app apontando para o projeto novo (variáveis `SUPABASE_*` na Vercel).
4. Baixe o backup mais recente da pasta **FinançasPro Backups** do Drive e rode:

```bash
npm install
SUPABASE_URL=https://NOVO.supabase.co \
SUPABASE_SERVICE_ROLE_KEY=chave_service_role_do_novo_projeto \
TARGET_EMAIL=seu@email \
node scripts/restore-backup.mjs financaspro-backup-AAAA-MM-DD-HHhMM.json
```

`TARGET_EMAIL` é o login de destino (os dados passam a pertencer a ele). Pode rodar de novo sem duplicar.

> Nunca coloque chaves, senhas ou arquivos de backup no repositório: ele é público.
