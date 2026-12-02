# Registro de incidentes

Erros reais de agentes durante a instalação do harness. Cada entrada traz o que aconteceu, a mudança no harness que impede a repetição e o commit dessa mudança (`git show --stat <hash>`).

Agentes usados: Claude Code (sessão principal, que fez o trabalho) e uma sessão nova do Claude Code em modo headless (`claude -p`), aberta numa worktree recém-criada para testar o AGENTS.md sem contexto prévio.

---

## 1. O README subia o Postgres numa porta já ocupada

- **O que aconteceu:** para medir a linha de base, o agente seguiu o README e rodou `docker compose up -d`. Falhou com `bind: address already in use` na 5432, ocupada pelo Postgres de outro projeto da máquina, que também usava a 3000. O compose tinha porta, nome de projeto e volume fixos, então uma segunda cópia do Balcão também cairia nesse conflito.
- **Mudança no harness:** `docker-compose.yml` com porta variável (`BALCAO_DB_PORT`) e ligada só em `127.0.0.1`. `npm run up` (`scripts/harness.mjs`) sobe um Postgres por cópia (`docker compose -p balcao-<id>`), escolhe portas livres por faixa e nunca usa 3000, 4000, 5173 e 5432.
- **Commit:** `501c6bb`

## 2. `npm ci` no npm 11 não gerou o Prisma Client

- **O que aconteceu:** o agente rodou `npm ci` em `api/` e foi direto para migrations e seed, supondo que o `postinstall` do `@prisma/client` tinha gerado o client. O npm 11 não roda scripts de instalação sem aprovação (`5 packages have install scripts not yet covered by allowScripts`), e o client ficou sem gerar.
- **Mudança no harness:** a subida roda `npx prisma generate` explicitamente depois de instalar, em vez de depender do `postinstall`.
- **Commit:** `501c6bb`

## 3. Relatório de teste gravado dentro de `api/` sujou o `git status`

- **O que aconteceu:** o agente rodou `npx vitest run` por um proxy de linha de comando que reescreve comandos. O proxy gravou um relatório em `api/.vitest/json/output.json`, deixando um arquivo não rastreado no repositório. O `kit-gates/verificar.sh` se recusa a rodar com o `git status` sujo.
- **Mudança no harness:** os gates (`scripts/gates.mjs`) chamam os binários de `node_modules/.bin` diretamente e gravam toda saída (inclusive o JSON do vitest) em `.harness/gates/`, que está no `.gitignore`. Nenhuma verificação escreve dentro de `api/` ou `web/`.
- **Commit:** `ab08e4b`

## 4. `npm uninstall` reescreveu o `package-lock.json` inteiro

- **O que aconteceu:** para tirar o `lodash` (G10), o agente rodou `npm uninstall lodash`. O npm 11 acrescentou `"peer": true` em dezenas de pacotes sem relação com a remoção (+37 linhas). O agente viu no diff, restaurou o lockfile e removeu só as entradas do `lodash`.
- **Mudança no harness:** o AGENTS.md (seção Dependências) e o `docs/ambiente.md` mandam instalar só com `npm ci` (via `npm run up`) e conferir o diff do lockfile depois de adicionar ou remover dependência.
- **Commit:** `1638d7d`

## 5. O hook de pre-commit rodou com Node 20 e falhou sem explicar

- **O que aconteceu:** no primeiro commit com o hook ativo, os gates acusaram `vitest falhou sem apontar arquivo` e `knip falhou sem relatório`. O git chamou o hook com o PATH da sessão do agente, que tinha o Node 20, e as ferramentas quebraram (`styleText` não existe no `node:util` do Node 20). O commit foi bloqueado, o que é correto, mas sem dizer por quê.
- **Mudança no harness:** `scripts/gates.mjs` recusa Node menor que 22 com mensagem clara (veja `.nvmrc`). O `.githooks/pre-commit` ativa o Node do `.nvmrc` pelo nvm quando o PATH traz um Node antigo.
- **Commit:** `3206771`

## 6. Um agente novo rodou os testes antes de preparar a cópia

- **O que aconteceu:** a sessão nova (`claude -p`, numa worktree recém-criada) recebeu uma tarefa pequena. Ela respeitou as regras de camada (config em `config/`, injeção pelo `container.ts`), mas rodou `npm --prefix api test` antes de qualquer instalação (`vitest: command not found`) e contornou com `npm ci --prefix api` na mão. O Prisma Client ficou sem gerar, e os gates passaram a acusar erros G1 falsos (`Module "@prisma/client" has no exported member 'Role'`), que mandariam o agente "corrigir" tipos que estavam certos.
- **Mudança no harness:** novo `npm run setup` (dependências, `prisma generate` e hook, sem Docker); o `up` passa a usá-lo. Os gates conferem antes se as dependências e o Prisma Client existem e, se faltar algo, param pedindo `npm run setup`. O AGENTS.md diz qual é o primeiro comando numa cópia nova e proíbe `npm ci`/`npm install` na mão.
- **Commits:** `2afef51` (setup, pré-checagem e AGENTS.md) e `d462de1` (a pré-checagem do Prisma Client passa a olhar o `schema.prisma`, porque o `index.d.ts` existe mesmo sem o generate).
