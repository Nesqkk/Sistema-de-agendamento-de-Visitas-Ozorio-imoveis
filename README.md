# Sistema de Agendamento — Manoel Ozório Imóveis

Versão refatorada em **JavaScript puro + Node.js**, sem TypeScript, interfaces, typings ou etapa de transpilação. O sistema continua mobile-first e mantém o escopo anterior: imóveis de locação, links rastreáveis, disponibilidade, prevenção de conflito, painel, cancelamento, remarcação, CSV, sincronização do portal, e-mail, Google Agenda, logs, testes e PostgreSQL.

## Stack atual

- Node.js 20+ / recomendado Node.js 22 LTS
- JavaScript ES Modules (`.js`)
- Express 5
- HTML/EJS + CSS + JavaScript puro no navegador
- PostgreSQL
- `pg` para acesso ao banco, sem ORM obrigatório
- Axios + Cheerio para sincronizar os imóveis
- Google Calendar API opcional
- Nodemailer/SMTP opcional
- Docker opcional

Não existe nenhum arquivo `.ts`/`.tsx` e não existe `tsc`, `tsx`, `ts-node` ou processo de build de TypeScript.

---

## Regras de negócio da agenda

### Dias

Somente **segunda a sexta-feira**. Sábados, domingos, feriados e datas passadas são bloqueados.

### Janelas

- Manhã: **08:40–11:50**
- Almoço: **12:00–13:00** — nenhuma visita pode ocorrer nesse intervalo
- Tarde: **13:10–16:30**
- Visita padrão: **60 minutos**
- Exceções de encerramento:
  - início **16:00** → 30 minutos
  - início **16:30** → 30 minutos

A grade é calculada em passos de **10 minutos**. O sistema só exibe um início quando a visita completa cabe na janela. Por isso, no turno da manhã, por exemplo, uma visita padrão não pode iniciar depois de 10:50, pois precisa terminar até 11:50.

Os dois horários finais são exceções explícitas. Uma visita iniciada às 16:30 termina às 17:00.

### Logística e distância

A disponibilidade não depende apenas do imóvel estar livre. O sistema também verifica os agendamentos do atendente e calcula se existe tempo suficiente entre uma visita e outra.

1. Se ambos os imóveis tiverem `latitude` e `longitude`, é usada distância geográfica (Haversine) com uma estimativa urbana conservadora.
2. Se ainda não houver coordenadas, é utilizada a matriz de bairros em `src/data/travel-rules.json`.
3. Além do deslocamento, é acrescentada a margem `KEY_HANDOFF_MINUTES`, configurável no `.env`, para logística/chaves.
4. Um horário é removido da lista quando a visita anterior ou a próxima tornaria a rota inviável.

A matriz de bairros pode ser ajustada pela imobiliária sem alterar o código principal. Para particularidades de um imóvel específico (portaria demorada, retirada especial de chave, acesso mais distante etc.), use `properties.extra_transition_minutes` ou um item em `propertyOverrides` dentro de `src/data/travel-rules.json`.

---

## Imóveis e site da imobiliária

A fonte padrão é o portal oficial de imóveis para locação definido em:

```env
PROPERTY_SOURCE_URL=https://www.manoelozorioimoveis.com.br/buscar?availability=rent&order=neighborhood&search_type=properties_map
```

O sincronizador percorre as páginas do portal, identifica os códigos disponíveis e atualiza a tabela `properties`. Imóveis que deixam de aparecer após uma sincronização válida são marcados como inativos, sem apagar o histórico de visitas.

Executar manualmente:

```bash
npm run sync:properties
```

Também existe o botão **Sincronizar imóveis** no painel e o processo `npm run scheduler`, que executa a sincronização diária às 03:00 no fuso `America/Sao_Paulo`.

---

## Estrutura atualizada

```text
agendamento-visitas-node/
├── credentials/
│   └── .gitkeep
├── scripts/
│   ├── backup-postgres.js
│   ├── check-project.js
│   ├── init-db.js
│   ├── scheduler.js
│   ├── setup.js
│   └── sync-properties.js
├── src/
│   ├── data/
│   │   └── travel-rules.json
│   ├── db/
│   │   ├── pool.js
│   │   └── schema.sql
│   ├── middleware/
│   │   └── auth.js
│   ├── public/
│   │   ├── css/style.css
│   │   └── js/app.js
│   ├── routes/
│   │   ├── admin.js
│   │   ├── api.js
│   │   └── public.js
│   ├── services/
│   │   ├── appointmentService.js
│   │   ├── calendarService.js
│   │   ├── csvService.js
│   │   ├── emailService.js
│   │   ├── logisticsService.js
│   │   ├── propertyService.js
│   │   ├── scheduleService.js
│   │   └── scraperService.js
│   ├── utils/
│   │   ├── logger.js
│   │   └── time.js
│   ├── views/
│   │   ├── admin/
│   │   ├── partials/
│   │   ├── error.ejs
│   │   ├── not-found.ejs
│   │   ├── schedule.ejs
│   │   └── success.ejs
│   ├── config.js
│   └── server.js
├── tests/
│   └── schedule.test.js
├── .env.example
├── .gitignore
├── database.sql
├── docker-compose.yml
├── Dockerfile
├── package.json
├── render.yaml
└── README.md
```

---

# Executar no macOS Ventura 13.7.8

## 1. Conferir o Node.js

No Terminal:

```bash
node -v
npm -v
```

Use Node.js 20 ou superior. Node 22 LTS é recomendado.

## 2. Conferir o PostgreSQL

```bash
psql --version
```

Se o comando não existir, mas o PostgreSQL estiver instalado pelo Postgres.app, abra o aplicativo e configure o PATH conforme a instalação. Também é possível criar o banco pelo pgAdmin.

Crie o banco:

```bash
createdb agendamento_visitas
```

ou:

```bash
psql postgres
CREATE DATABASE agendamento_visitas;
\q
```

## 3. Instalar dependências

Entre na pasta do projeto:

```bash
cd caminho/para/agendamento-visitas-node
npm install
```

## 4. Criar o `.env`

O processo é multiplataforma; não depende de `cp` ou caminhos fixos:

```bash
npm run setup
```

Na primeira execução ele cria `.env` a partir de `.env.example` e tenta inicializar as tabelas.

Revise principalmente:

```env
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/agendamento_visitas
SESSION_SECRET=uma-chave-grande
ADMIN_EMAIL=seu-email
ADMIN_PASSWORD=sua-senha
```

Se o seu usuário/senha do PostgreSQL forem diferentes, altere `DATABASE_URL`.

## 5. Inicializar banco, sincronizar e rodar

```bash
npm run db:init
npm run sync:properties
npm run dev
```

Abra:

- Cliente: `http://127.0.0.1:5000/agendar?ref=atendimento`
- Painel: `http://127.0.0.1:5000/painel/login`

---

# Executar no Windows 11

Os scripts do `package.json` usam Node.js e `path`, portanto os mesmos comandos funcionam em PowerShell, Prompt de Comando e terminal do VS Code.

## 1. Conferir Node

PowerShell:

```powershell
node -v
npm -v
```

## 2. PostgreSQL

Abra o **pgAdmin 4** e crie um banco chamado:

```text
agendamento_visitas
```

Ou, se `psql` estiver no PATH:

```powershell
createdb agendamento_visitas
```

## 3. Instalar o projeto

```powershell
cd C:\caminho\para\agendamento-visitas-node
npm install
npm run setup
```

Revise o `.env`. Exemplo local:

```env
DATABASE_URL=postgresql://postgres:SUA_SENHA@127.0.0.1:5432/agendamento_visitas
```

Depois:

```powershell
npm run db:init
npm run sync:properties
npm run dev
```

Abra `http://127.0.0.1:5000/agendar?ref=atendimento`.

### Se `psql` ou `pg_dump` não forem reconhecidos

A aplicação em si não exige `psql` no PATH, pois se conecta via Node.js. O PATH só é necessário para comandos de terminal como `createdb` e `npm run backup`. No Windows, normalmente os binários ficam em algo parecido com:

```text
C:\Program Files\PostgreSQL\17\bin
```

A versão pode ser diferente. Adicione a pasta real do seu PostgreSQL à variável `Path` do Windows ou use pgAdmin para criar o banco.

---

## Compatibilidade Mac + Windows

As seguintes decisões evitam quebra por sistema operacional:

- todos os caminhos internos usam `path.join()` / `path.resolve()`;
- a raiz do projeto é obtida por `fileURLToPath(import.meta.url)`;
- não existem caminhos como `/Users/...` ou `C:\Users\...` no código;
- configuração sensível fica no `.env`;
- o `npm run setup` copia o `.env.example` usando Node.js, sem `cp`/`copy`;
- o scraper usa HTTP com Axios/Cheerio, sem Puppeteer/Selenium e sem depender de Chrome instalado;
- os scripts `npm run ...` são os mesmos nos dois sistemas;
- data/hora usam explicitamente `America/Sao_Paulo`, evitando diferenças do relógio do sistema;
- arquivos de credenciais Google são resolvidos a partir da raiz do projeto.

---

## Links rastreáveis

Exemplo:

```text
http://127.0.0.1:5000/agendar?ref=joao&nome=Maria&codigo=1299
```

- `ref`: identifica o atendente/origem
- `nome`: pré-preenche o nome do cliente
- `codigo`: pré-seleciona o imóvel, quando estiver ativo

Os atendentes reais ficam na tabela `attendants`. Existe um atendente padrão chamado `atendimento`.

---

## Cancelamento e remarcação

Após confirmar, o cliente recebe uma página com:

- baixar evento `.ics`;
- abrir o Google Agenda;
- adicionar automaticamente via OAuth, se configurado;
- remarcar;
- cancelar.

A remarcação consulta novamente toda a disponibilidade e as regras de logística antes de gravar o novo horário.

---

## Google Agenda

### Link e `.ics`

Funcionam sem credenciais Google.

### OAuth do cliente

Crie um projeto no Google Cloud, ative a Calendar API e configure um OAuth Web Client. O callback local deve ser:

```text
http://127.0.0.1:5000/google/callback
```

Salve o JSON em:

```text
credentials/google-oauth-client.json
```

### Agenda interna

Salve a conta de serviço em:

```text
credentials/google-service-account.json
```

Compartilhe a agenda interna com a conta de serviço e configure:

```env
ATTENDANT_CALENDAR_ID=...
```

Credenciais reais estão ignoradas pelo `.gitignore`.

---

## E-mail

Ative no `.env`:

```env
MAIL_ENABLED=true
MAIL_HOST=smtp.gmail.com
MAIL_PORT=587
MAIL_USE_TLS=true
MAIL_USERNAME=...
MAIL_PASSWORD=...
MAIL_FROM=Manoel Ozorio Imoveis <...>
```

O envio de confirmação possui até três tentativas e uma falha de SMTP não desfaz um agendamento já confirmado no banco.

---

## PostgreSQL e concorrência

A confirmação e a remarcação ocorrem em transação `SERIALIZABLE` e usam locks transacionais por **imóvel/data** e **atendente/data**. Além disso, existe índice único parcial para impedir dois agendamentos ativos do mesmo imóvel no mesmo início. A validação de disponibilidade também bloqueia qualquer sobreposição entre visitas do mesmo imóvel.

Isso protege tanto disputas simultâneas pelo mesmo imóvel quanto conflitos de rota do atendente.

O SQL completo também está disponível em `database.sql`.

---

## Backup

Com `pg_dump` disponível no PATH:

```bash
npm run backup
```

O arquivo é salvo em `backups/` no formato custom do PostgreSQL. Em produção, prefira também os backups nativos do provedor.

---

## Testes e verificação

```bash
npm test
npm run check
```

`npm run check` verifica a sintaxe dos arquivos JavaScript e falha se encontrar `.ts` ou `.tsx` no projeto.

---

## Docker

Depois de criar `.env`:

```bash
docker compose up --build
```

Se a versão do Docker Desktop não for compatível com o Mac utilizado, rode Node.js e PostgreSQL nativamente; Docker não é obrigatório para desenvolvimento.

---

## Rotas principais

| Método | Rota | Função |
|---|---|---|
| GET | `/agendar` | Página pública de seleção e agendamento |
| GET | `/api/properties` | Imóveis ativos |
| GET | `/api/availability` | Horários possíveis com regras de rota |
| POST | `/api/appointments` | Confirmar visita |
| POST | `/api/appointments/:token/reschedule` | Remarcar visita |
| GET | `/sucesso/:token` | Confirmação e gestão do agendamento |
| POST | `/cancelar/:token` | Cancelar visita |
| GET | `/calendar/:token.ics` | Arquivo de calendário |
| GET | `/google-calendar/:token` | Link do Google Agenda |
| GET | `/google/connect/:token` | OAuth do cliente |
| GET | `/painel/login` | Login do painel |
| GET | `/painel` | Painel administrativo |
| GET | `/painel/csv` | Exportação CSV |
| POST | `/painel/sync-properties` | Sincronização manual |

---

## Antes de publicar

1. Troque `SESSION_SECRET`, `ADMIN_EMAIL` e `ADMIN_PASSWORD`.
2. Use PostgreSQL com backup e conexão segura.
3. Configure HTTPS e `APP_BASE_URL` com o domínio final.
4. Cadastre os atendentes reais na tabela `attendants`.
5. Revise `src/data/travel-rules.json` com tempos reais observados pela imobiliária.
6. Complete latitude/longitude dos imóveis quando possível para melhorar a logística.
7. Valide o scraper depois de mudanças no layout do portal.
8. Configure política de privacidade/LGPD e retenção de dados antes do uso público.
