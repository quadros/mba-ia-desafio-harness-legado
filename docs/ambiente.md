# Ambiente

Tudo passa por `scripts/harness.mjs`, chamado pelos scripts da raiz:

| Comando | O que faz |
|---|---|
| `npm run setup` | Só prepara a cópia: dependências (`npm ci`), Prisma Client e hook do Git. Não precisa de Docker; basta para `npm run gates` e para os testes unitários. |
| `npm run up` | Faz o setup e sobe (ou reinicia) esta cópia: Postgres, `api/.env`, migrations, seed, API, worker e front. Termina com os endereços. |
| `npm run status` | Mostra endereços e se API, worker e front estão rodando. |
| `npm run down` | Encerra os processos desta cópia e para o Postgres dela. Os dados ficam no volume. |

Pré-requisitos: Node 22 ou superior (`.nvmrc` pede o 24) e Docker com `docker compose`. Nada mais: o resto roda em `node_modules` ou em container.

## Uma cópia, um conjunto de recursos

Uma cópia é a pasta do repositório: o clone principal ou uma worktree (`git worktree add ../outra`). O id da cópia sai do nome da pasta mais um hash do caminho absoluto (ex.: `copia-b-3c7ff7`).

| Recurso | Como fica isolado |
|---|---|
| Portas | API na faixa 4100-4599, front na 5200-5699 e Postgres na 15400-15899. A primeira porta testada depende do hash da cópia; se estiver ocupada, a próxima livre é usada. As portas ficam em `.harness/state.json` e são reaproveitadas na próxima subida. As portas 3000, 4000, 5173 e 5432 nunca são usadas. |
| Banco | Um Postgres por cópia: `docker compose -p balcao-<id>`, ligado só em `127.0.0.1:<porta>`. Volume próprio (`balcao-<id>_pgdata`). |
| Anexos | `<cópia>/.harness/uploads` (caminho absoluto em `UPLOAD_DIR`). |
| Processos | API (`npm run dev`), worker (`npm run worker`) e front (`npm run dev` em `web/`), cada um líder do próprio grupo de processos. PID e horário de início ficam em `.harness/state.json`; o `down` só encerra processo cujo horário de início confere, então nunca mata processo de outra cópia. |
| Configuração | `api/.env` é gerado a partir do `api/.env.example` e reescreve só `DATABASE_URL`, `DATABASE_URL_TEST`, `PORT`, `CORS_ORIGIN` e `UPLOAD_DIR`. `AI_MODE`, `OPENAI_API_KEY`, `JWT_SECRET` e `TRIAGE_INTERVAL_MS` são preservados. O front recebe `VITE_API_URL` e `BALCAO_WEB_PORT` pelo ambiente. |
| Logs | `.harness/logs/api.log`, `worker.log` e `web.log`. |

`.harness/` está no `.gitignore`.

## Subir de novo sem derrubar

O `npm run up` é idempotente:

- dependências: `npm ci` só roda quando o `package-lock.json` (ou a versão do Node) muda; há um marcador em `node_modules/.balcao-lock-hash`;
- banco: se o Postgres da cópia já está no ar, a porta dele é mantida;
- seed (`api/prisma/seed.ts`): faz `upsert` das três contas por e-mail (senha e papel voltam ao padrão) e cria cada chamado de exemplo só se ele ainda não existir;
- processos: os desta cópia são encerrados e iniciados de novo, com o código atual.

## Hook do Git

O `npm run setup` (e, portanto, o `npm run up`) roda `git config core.hooksPath .githooks`. A partir daí, o `.githooks/pre-commit` roda os gates antes de cada commit. Worktrees do mesmo repositório compartilham essa configuração.

## Dependências e lockfiles

- Instale com `npm run setup` (ou `npm run up`), que usa `npm ci`. O `npm ci` respeita o lockfile como está.
- Os gates conferem se as dependências e o Prisma Client existem; se faltar algo, param pedindo `npm run setup`, em vez de acusar erros de tipo falsos.
- O npm 11 reescreve metadados do `package-lock.json` (ex.: acrescenta `"peer": true`) em `npm install` e `npm uninstall`, mesmo em pacotes que você não mexeu. Depois de adicionar ou remover dependência, confira o `git diff` do lockfile e deixe só o que é da mudança.
- O npm 11 também não roda scripts de instalação sem aprovação. Por isso o `npm run up` roda `prisma generate` explicitamente, em vez de depender do `postinstall` do `@prisma/client`.

## Testes de integração (opcional)

Os testes de `api/test/integration/` usam o banco `balcao_test` no Postgres da cópia (`DATABASE_URL_TEST` no `api/.env`). Para preparar, com a cópia no ar:

```bash
docker compose -p "$(node -p "require('./.harness/state.json').project")" exec db psql -U balcao -c "CREATE DATABASE balcao_test"
cd api && DATABASE_URL="$(grep ^DATABASE_URL_TEST= .env | cut -d= -f2-)" npx prisma migrate deploy && npm run test:integration
```

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| `Node X encontrado; é preciso Node 22` | `nvm use` (lê o `.nvmrc`) ou instale o Node LTS. |
| `Docker não está respondendo` | Abra o Docker e rode `npm run up` de novo. |
| `api não respondeu` ou `o worker caiu` | Leia `.harness/logs/<processo>.log`. O `npm run up` mostra as últimas linhas. |
| Porta ocupada | Não precisa fazer nada: o `npm run up` escolhe outra e avisa. |
| Chamado parado em "Em triagem" | `npm run status`; se o worker estiver parado, `npm run up`. |
| Front com erro de CORS | Abra o front pelo endereço exato do `npm run up` (`http://localhost:<porta>`). |
