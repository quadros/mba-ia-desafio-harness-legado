# Arquitetura

## API (`api/src/`)

```
main.ts               sobe o Express na porta da config
config/env.ts         ÚNICO leitor de process.env (validado com zod)
domain/               tipos e erros de negócio (AppError); não importa nenhuma outra camada
http/                 app Express, rotas, middlewares e o mapeamento AppError -> resposta
services/             regras de negócio; container.ts monta tudo
repositories/         acesso ao banco (Prisma); ÚNICO lugar com @prisma/client
integrations/         cliente de IA (fake e OpenAI); ÚNICO lugar com openai
jobs/triage-worker.ts entrada do worker: loop que chama triageService.runOnce()
```

Quem pode importar quem:

| De \ Para | config | domain | http | services | repositories | integrations | @prisma/client | express/multer | openai |
|---|---|---|---|---|---|---|---|---|---|
| `http/` | sim | sim | sim | sim | **não (G4)** | não | **não (G4)** | sim | **não (G7)** |
| `services/` | sim | sim | **não (G6)** | sim | sim | sim | **não (G12)** | **não (G6)** | **não (G7)** |
| `repositories/` | sim | sim | não | não | sim | não | sim | não | não |
| `integrations/` | sim | sim | não | não | não | sim | não | não | sim |
| `jobs/` | sim | sim | não | sim | não | não | **não (G12)** | não | **não (G7)** |

Sem ciclos (G9) em nenhuma direção.

### Onde colocar cada coisa

- **Rota nova:** arquivo em `http/routes/`, registrado em `http/app.ts`. A rota valida o formato HTTP, chama um serviço importado de `services/container.ts` e monta a resposta. Erros saem como `{"error": "...", "message": "..."}` pelo `errorHandler` de `http/errors.ts`.
- **Regra de negócio:** um serviço em `services/` que recebe repositórios e dependências pelo construtor e lança `AppError(status, code, message)`. Ligue o serviço em `services/container.ts`. Teste unitário ao lado (`*.test.ts`), com repositórios falsos e sem banco.
- **Consulta nova:** método no repositório (interface + implementação Prisma). Os tipos de retorno saem do próprio repositório (ex.: `UserRecord`, `ReplyWithAuthor`) para os serviços não importarem o Prisma.
- **Variável de ambiente nova:** campo no schema de `config/env.ts`, entrada no `api/.env.example` e, se ela variar por cópia, em `writeApiEnv` de `scripts/harness.mjs`. Serviço que precisa do valor recebe pelo construtor no `container.ts`; assim os testes unitários não dependem do ambiente.
- **Upload:** a rota repassa `req.file` (multer) para o serviço como `UploadedFile`; o serviço nunca vê o `req`.

## Front (`web/src/`)

```
main.tsx       rotas do React Router
config/        ÚNICO leitor de import.meta.env (API_URL)
api/           chamadas HTTP (fetch) e os tipos do contrato da API
pages/         telas
components/    componentes compartilhados
utils/         formatação e rótulos
styles.css     CSS único, sem biblioteca de componentes
```

O front não importa nada de `api/` (G8). Os tipos do contrato (`Ticket`, `TicketCategory` etc.) ficam declarados em `web/src/api/tickets.ts`. O token fica no `localStorage` (`token` e `user`).

## Worker

Processo separado (`npm run worker`). A cada `TRIAGE_INTERVAL_MS`, `TriageService.runOnce()` pega até 10 chamados com `triageStatus = pending`, classifica pelo `AiClient` e grava `done` com categoria e prioridade, ou `failed` quando a IA falha (`[falha-ia]` no título força a falha no modo fake).
