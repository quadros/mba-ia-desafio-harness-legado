# AGENTS.md: Balcão

Central de chamados: API (Express + Prisma + Postgres), worker de triagem por IA e front (React + Vite).
Este arquivo é o índice. O detalhe está em `docs/`.

## Ambiente (Node 22+ e Docker)
- Cópia nova (clone ou worktree): o primeiro comando é `npm run setup` (dependências, Prisma Client e hook; não precisa de Docker) ou `npm run up`. Sem isso, testes e gates não rodam.
- Subir esta cópia: `npm run up`. Faz o setup, sobe o Postgres, migra, roda a seed e sobe API, worker e front. Pode repetir sem derrubar.
- Ver endereços e processos: `npm run status`. Derrubar só esta cópia: `npm run down`.
- Cada worktree tem portas, banco, pasta de anexos e worker próprios. Os endereços saem no `npm run up`; os logs ficam em `.harness/logs/`.
- Não fixe porta nem mate processo por porta: o `npm run up` escolhe portas livres e reinicia o que é desta cópia. Detalhe: `docs/ambiente.md`.

## Contas da seed
| Papel | E-mail | Senha |
|---|---|---|
| admin | `admin@balcao.dev` | `Admin@123` |
| atendente | `agente@balcao.dev` | `Agente@123` |
| cliente | `cliente@balcao.dev` | `Cliente@123` |

## Antes de dizer que terminou
- `npm run gates` roda G1 a G12 e termina com uma linha por violação (`<ID> <arquivo> <detalhe>`). Precisa passar.
- Uma regra só: `npm run gates -- --only G4`. Logs de cada ferramenta: `.harness/gates/`.
- O hook `.githooks/pre-commit` roda os gates e bloqueia o commit. Não use `--no-verify`.
- Proibido esconder violação: nada de `eslint-disable`, `@ts-ignore`, `@ts-expect-error` ou `@ts-nocheck`, e nenhum arquivo excluído das ferramentas. Corrija o código.
- A API HTTP não muda (rotas, corpos, status e códigos de erro). Prova: `cd blackbox && npm ci && API_URL=<API> npm test`, onde `<API>` é a linha "API:" do `npm run up`.
- Testes unitários: `api/src/**/*.test.ts`, ao lado do código e sem banco (`cd api && npm test`).

## Regras de camada (api/src)
- `http/` (rotas e middlewares) usa `services/`, `domain/` e `config/`. Nunca `repositories/` nem `@prisma/client` (G4).
- `services/` não importa express, multer nem `http/`, nem com `import type` (G6). Erro de negócio: `AppError` de `domain/errors.ts`.
- `services/container.ts` monta serviços com repositórios, IA e config; rotas e worker importam de lá.
- Só `repositories/` importa `@prisma/client` (G12). Só `integrations/` importa `openai` (G7).
- `process.env` só em `api/src/config/` e `import.meta.env` só em `web/src/config/` (G5). Host, porta e `/tmp` também só lá (G11).
- `web/` não importa nada de `api/`, nem tipo (G8): declare o tipo em `web/src/api/`.
- Sem import circular (G9). Sem arquivo, export ou dependência sem uso (G10): apague o que sobrou.
- Detalhe e exemplos: `docs/arquitetura.md` e `docs/gates.md`.

## Dependências
- `npm run setup` e `npm run up` instalam com `npm ci` e geram o Prisma Client. Não rode `npm ci` ou `npm install` na mão: o npm 11 pula o `postinstall` do Prisma.
- Para tirar ou pôr dependência, confira o diff do `package-lock.json`: o npm 11 reescreve metadados de pacotes que você não mexeu (`docs/ambiente.md`).
- Biblioteca nova em `api/` ou `web/` só com o pedido explícito de quem pediu a tarefa.

## IA
- Modo fake por padrão (`AI_MODE=fake` em `api/.env`): classifica por palavras-chave e não usa chave.
- `[falha-ia]` no título força a falha da triagem.

## Onde está o detalhe
- `docs/ambiente.md`: isolamento das cópias, `.harness/`, problemas comuns.
- `docs/gates.md`: cada regra, a ferramenta e como validar com `kit-gates/`.
- `docs/arquitetura.md`: camadas, onde colocar rota, serviço e repositório.
- `docs/incidentes.md`: erros de agentes e a mudança no harness que evita a repetição.
