# Balcão

Central de chamados da empresa. Clientes abrem chamados, uma IA faz a triagem (categoria e prioridade) em segundo plano, atendentes assumem, respondem e resolvem, e o admin acompanha as estatísticas.

- `api/`: API em Express + Prisma + Postgres e o worker de triagem (processo separado).
- `web/`: front em React + Vite.
- `blackbox/`: testes caixa-preta da API, que são o contrato do que ela responde.
- `kit-gates/`: kit que planta violações e confere se os gates barram.
- `scripts/`: o harness (subida, derrubada e gates).

Este repositório tem um **harness**: um comando sobe tudo, várias cópias (worktrees) rodam ao mesmo tempo sem conflito, e gates automáticos barram desvios de arquitetura antes do commit. Agentes de código começam pelo [AGENTS.md](AGENTS.md).

## Como rodar

### Pré-requisitos

- Node.js 22 ou superior (o `.nvmrc` pede o 24 LTS)
- Docker com `docker compose`
- Git

Nada mais precisa estar instalado: as ferramentas vêm do `npm ci` e o Postgres roda em container.

### Comandos

Na raiz do repositório, a partir de um clone limpo:

```bash
npm run up       # sobe tudo desta cópia; pode rodar de novo sem derrubar
npm run status   # mostra endereços e processos
npm run down     # derruba só o que esta cópia subiu
npm run gates    # roda as regras G1 a G12
npm run setup    # opcional: só dependências, Prisma Client e hook (sem Docker)
```

O `npm run up` instala as dependências (`npm ci` na raiz, em `api/` e em `web/`), gera o Prisma Client, sobe um Postgres só desta cópia, gera o `api/.env`, aplica as migrations, roda a seed (idempotente), sobe API, worker e front em segundo plano, espera todos responderem e ativa o hook de pre-commit.

### O que a subida informa

```
Balcão no ar.
cópia:   copia-a-1f2e3d
API:     http://localhost:4474   (health: http://localhost:4474/api/health)
front:   http://localhost:5574
banco:   postgresql://balcao:balcao@localhost:15774/balcao   (docker compose -p balcao-copia-a-1f2e3d)
anexos:  /caminho/da/copia-a/.harness/uploads
logs:    /caminho/da/copia-a/.harness/logs
Para derrubar: npm run down
```

Abra o endereço do **front** no navegador. As portas variam por cópia.

### Duas cópias ao mesmo tempo

```bash
git worktree add ../copia-b
cd ../copia-b && npm run up
```

A segunda cópia recebe outras portas, outro Postgres, outra pasta de anexos e outro worker. O front de cada uma conversa só com a API dela.

### Testes

```bash
cd api && npm test                                  # unitários, sem banco (também rodam nos gates, G3)
cd blackbox && npm ci && API_URL=<API> npm test     # caixa-preta, com <API> da saída do npm run up
```

Testes de integração (opcionais, banco `balcao_test`): veja [docs/ambiente.md](docs/ambiente.md#testes-de-integração-opcional).

## Contas da seed

| Papel | E-mail | Senha |
|---|---|---|
| admin | `admin@balcao.dev` | `Admin@123` |
| atendente | `agente@balcao.dev` | `Agente@123` |
| cliente | `cliente@balcao.dev` | `Cliente@123` |

A IA roda em **modo fake** por padrão (`AI_MODE=fake` no `api/.env`): classifica por palavras-chave e não precisa de chave. `[falha-ia]` no título força a falha da triagem. Para usar a OpenAI, coloque `AI_MODE=openai` e `OPENAI_API_KEY` no `api/.env`; o `npm run up` preserva esses valores.

## Gates

`npm run gates` roda todas as verificações, sem parar na primeira falha, e termina com uma linha por violação (`<ID> <arquivo> <detalhe>`). Sai com código diferente de zero se qualquer regra falhar. O hook `.githooks/pre-commit` roda os mesmos gates (inclusive tipos e lint) e bloqueia o commit.

| ID | Regra | Ferramenta |
|---|---|---|
| G1 | Zero erro de tipo em `api/` e `web/` | `tsc --noEmit` |
| G2 | Lint sem erro e sem warning em `api/` e `web/` (variável e import sem uso, `any` explícito, comentários de supressão) | ESLint + typescript-eslint |
| G3 | Testes unitários da API passam | vitest |
| G4 | `api/src/http/` não importa `@prisma/client` nem `api/src/repositories/` | dependency-cruiser |
| G5 | `process.env` só em `api/src/config/`; `import.meta.env` só em `web/src/config/` | ESLint (regra própria `balcao/env-fora-de-config`) |
| G6 | `api/src/services/` não importa express, multer nem `api/src/http/`, nem só o tipo | dependency-cruiser |
| G7 | `openai` só em `api/src/integrations/` | dependency-cruiser |
| G8 | `web/` não importa arquivos de `api/`, nem só o tipo | dependency-cruiser |
| G9 | Nenhum import circular em `api/src/` e `web/src/` | dependency-cruiser |
| G10 | Nenhum arquivo, export (inclusive de tipo) ou dependência sem uso em `api/` e `web/` | knip |
| **G11** | **Própria:** nenhum endereço fixo (host, porta, `/tmp`) em `api/src/` e `web/src/` fora de `config/` | ESLint (regra própria `balcao/endereco-fixo`) |
| **G12** | **Própria:** só `api/src/repositories/` importa `@prisma/client` | dependency-cruiser |

Motivação das regras próprias:

- **G11.** O Balcão tinha CORS preso em `localhost:5173`, a URL `localhost:4000` repetida no front e anexos em `/tmp/balcao/uploads`. Por isso duas cópias não rodavam juntas. A G5 não pega endereço escrito direto no código.
- **G12.** O worker criava o próprio `PrismaClient` lendo `process.env`. A G4 protege só `http/`, e a G12 fecha o acesso ao banco para todo o resto.

### Aplicar os exemplos de violação das regras próprias

Os exemplos ficam em `kit-gates/violacoes/G11-*` e `kit-gates/violacoes/G12-*`, no formato do kit. Com o `git status` limpo e as dependências instaladas (`npm run up` ou `npm run setup`):

```bash
bash kit-gates/verificar.sh . "npm run gates" G11
bash kit-gates/verificar.sh . "npm run gates" G12
```

O kit aplica cada exemplo, confere que os gates falham com a linha `G11 <arquivo>` (ou `G12`) e desfaz. Para aplicar um exemplo na mão:

```bash
cp kit-gates/violacoes/G12-a-prisma-no-servico/arquivos/api/src/services/contagem-direta.ts.modelo api/src/services/contagem-direta.ts
npm run gates   # falha: "G12 api/src/services/contagem-direta.ts ..."
rm api/src/services/contagem-direta.ts
```

Para validar G1 a G10: `bash kit-gates/verificar.sh . "npm run gates"`. Detalhes de cada regra, inclusive como os imports só de tipo são pegos, estão em [docs/gates.md](docs/gates.md).

## Decisões

### Como as cópias foram isoladas

- **Identidade:** cada cópia é a pasta do repositório. O id vem do nome da pasta mais o hash do caminho, e tudo o que a cópia gera fica em `.harness/` (fora do Git).
- **Portas:** `npm run up` escolhe portas livres por faixa (API 4100+, front 5200+, Postgres 15400+), começando num deslocamento derivado do hash. As portas ficam gravadas e são reaproveitadas. As portas fixas antigas (3000, 4000, 5173 e 5432) nunca são usadas.
- **Banco:** um Postgres por cópia (`docker compose -p balcao-<id>`) com volume próprio. Derrubar uma cópia não toca no banco da outra. Escolhemos isso em vez de várias bases num Postgres compartilhado para que o `down` de uma cópia não dependa das outras.
- **Anexos e worker:** pasta de anexos em `.harness/uploads` de cada cópia; cada cópia tem o seu worker, lendo só o seu banco.
- **Endereços:** CORS, porta da API, pasta de anexos e URL da API no front saem da configuração da cópia (`api/.env` gerado e `VITE_API_URL`). Não há mais endereço fixo no código, e a G11 garante isso.
- **Processos:** cada processo é líder do próprio grupo, e PID e horário de início ficam gravados. O `down` encerra só processos cujo horário confere, então nunca mata o de outra cópia.
- **Subida repetida:** a seed faz `upsert` das contas e só cria os chamados de exemplo que ainda não existem. O `npm ci` só roda de novo quando o lockfile muda. Os processos da cópia são reiniciados.

### Como as violações que já existiam foram corrigidas

Os gates acenderam 82 violações no código original. Todas foram corrigidas, sem supressão e sem excluir arquivo, e a caixa-preta seguiu passando (51 de 51):

- **G4:** as rotas falavam com o Prisma e os repositórios. Agora usam serviços, montados num ponto único (`api/src/services/container.ts`). Estatísticas, health, `/me` e sugestão de resposta ganharam serviços próprios.
- **G6:** os serviços importavam `HttpError` de `http/` e o tipo `Request` do Express. O erro de negócio virou `AppError` em `domain/errors.ts`, convertido em resposta só por `http/errors.ts`. O upload passou a receber usuário e arquivo, não o `req`.
- **G7:** a rota de sugestão chamava a OpenAI direto. Agora usa o `AiClient` de `integrations/`, com a mesma resposta no modo fake.
- **G5 e G12:** variáveis de ambiente passaram para `config/env.ts`, validadas com zod. Serviço que precisa de configuração recebe o valor pelo construtor, então os testes unitários não dependem do ambiente. O worker deixou de criar o próprio `PrismaClient` e usa `TriageService` com o repositório.
- **G8:** o front importava tipos de `api/src/domain`. Os tipos do contrato agora estão em `web/src/api/tickets.ts`.
- **G9:** o ciclo `ticket-service` ↔ `notification-service` foi desfeito.
- **G2:** os `any` viraram tipos de verdade. Os repositórios exportam os tipos dos registros (`UserRecord`, `ReplyWithAuthor`) para os serviços não dependerem do Prisma.
- **G10:** saíram `utils/legacy-sla.ts`, o cálculo de SLA sem uso, `formatCurrency` e as dependências `lodash` e `axios`. O lockfile foi editado à mão para remover só esses pacotes.

### O que mudou na documentação para agentes

- O `CLAUDE.md` antigo mentia: citava `npm run migrate`, `api/src/controllers/`, `api/tests/`, axios e `store/`, que não existem, e mandava fixar portas e usar `kill -9`. Agora ele só aponta para o [AGENTS.md](AGENTS.md).
- O AGENTS.md é um índice com menos de 60 linhas: como subir, derrubar e rodar gates, contas da seed, regras de camada e onde está o detalhe. O detalhe fica em `docs/` ([ambiente](docs/ambiente.md), [gates](docs/gates.md), [arquitetura](docs/arquitetura.md)), lido só quando preciso.
- O AGENTS.md foi revisado depois de testado por um agente sem contexto prévio, numa worktree nova. O que esse agente errou virou o incidente 6 e o comando `npm run setup`.

## Registro de incidentes

[docs/incidentes.md](docs/incidentes.md): erros reais dos agentes durante este trabalho e a mudança no harness que impede cada um de se repetir.
