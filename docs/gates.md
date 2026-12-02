# Gates

`npm run gates` (`scripts/gates.mjs`) roda todas as ferramentas em paralelo, sem parar na primeira falha. O resultado é:

1. uma linha de status por ferramenta;
2. a lista de violações, uma por linha: `<ID> <arquivo> <detalhe>`. Para dependência sem uso, o detalhe traz o nome do pacote (ex.: `G10 api/package.json left-pad (dependência sem uso)`);
3. código de saída 1 se houver qualquer violação, 0 se não houver.

`npm run gates -- --only G1,G2` roda só as ferramentas dessas regras. A saída completa de cada ferramenta fica em `.harness/gates/<verificação>.log`.

## Regras

| ID | Invariante | Ferramenta | Configuração |
|---|---|---|---|
| G1 | Zero erro de tipo em `api/` e `web/` | `tsc --noEmit` de cada pacote | `api/tsconfig.json`, `web/tsconfig.json` |
| G2 | Lint sem erro e sem warning em `api/` e `web/`, com variável e import sem uso e `any` explícito | ESLint + typescript-eslint, `--max-warnings 0` | `eslint.config.mjs` |
| G3 | Testes unitários (`api/src/**/*.test.ts`) passam | vitest (`api/vitest.config.mts`) | |
| G4 | `api/src/http/` não importa `@prisma/client` nem `api/src/repositories/` | dependency-cruiser | `.dependency-cruiser.cjs` |
| G5 | `process.env` só em `api/src/config/`; `import.meta.env` só em `web/src/config/` | ESLint, regra `balcao/env-fora-de-config` | `scripts/eslint-balcao.mjs` |
| G6 | `api/src/services/` não importa express, multer nem `api/src/http/`, nem só o tipo | dependency-cruiser | `.dependency-cruiser.cjs` |
| G7 | `openai` só em `api/src/integrations/` | dependency-cruiser | `.dependency-cruiser.cjs` |
| G8 | `web/` não importa arquivos de `api/`, nem só o tipo | dependency-cruiser | `.dependency-cruiser.cjs` |
| G9 | Nenhum import circular em `api/src/` e `web/src/` | dependency-cruiser (`circular`) | `.dependency-cruiser.cjs` |
| G10 | Nenhum arquivo, export (inclusive de tipo) ou dependência declarada sem uso em `api/` e `web/` | knip (`--directory api` e `--directory web`) | sem configuração: o knip lê os scripts do `package.json` e as configs do vitest e do Vite para achar as entradas |
| G11 | Regra própria: nenhum endereço fixo fora de `src/config/` | ESLint, regra `balcao/endereco-fixo` | `scripts/eslint-balcao.mjs` |
| G12 | Regra própria: só `api/src/repositories/` importa `@prisma/client` | dependency-cruiser | `.dependency-cruiser.cjs` |

### Como cada caso difícil é pego

- **Imports só de tipo (G6, G8, G4, G12).** O dependency-cruiser roda com `tsPreCompilationDeps: true`. Sem essa opção, ele analisa o código depois que o TypeScript apaga os `import type`, e `import type { Request } from 'express'` passaria. Também conta `require()`, `import()` dinâmico e `export ... from`.
- **Formas de ler o ambiente (G5).** A regra lê a AST: `process.env`, `process['env']`, `globalThis.process.env`, `const { env } = process`, `import { env } from 'node:process'`, `require('process')`, `import.meta.env`, `import.meta['env']` e `const { env } = import.meta`.
- **Supressão.** O ESLint roda com `noInlineConfig: true`: comentários `eslint-disable` não desligam nada e geram aviso (que reprova a G2). `@ts-ignore`, `@ts-expect-error` e `@ts-nocheck` são proibidos pela regra `@typescript-eslint/ban-ts-comment`.
- **Ciclos.** Quando há ciclo, todos os arquivos dele aparecem na lista, e um ciclo só de tipos também conta.
- **Exceções.** As únicas são as que a própria regra define: `api/src/config/` e `web/src/config/` (G5 e G11) e `api/src/repositories/` (G12). Nenhum arquivo de `api/src/` ou `web/src/` fica fora de nenhuma ferramenta. Fora dessas pastas, o lint ignora só `node_modules/`, `dist/`, `.harness/`, `kit-gates/` (modelos de violação), `blackbox/` (contrato do repositório base) e `scripts/` (o próprio harness).
- **Parâmetros com `_`.** O ESLint aceita parâmetro sem uso que começa com `_`, porque o Express reconhece o handler de erro pela assinatura de 4 parâmetros (`_next`). Variáveis e imports sem uso continuam proibidos.

## Regras próprias

### G11: nenhum endereço fixo fora de `src/config/`

**Motivação.** O Balcão achava que era a única cópia no mundo: CORS preso em `http://localhost:5173`, `localhost:4000` repetido em três arquivos do front, anexos em `/tmp/balcao/uploads` compartilhados por todas as cópias, `app.listen` com porta padrão. Foi isso que impediu duas worktrees de rodar juntas. A G5 pega `process.env` fora de config, mas não pega o endereço escrito direto no código.

**O que barra** (em `api/src/` e `web/src/`, fora de `config/`): strings e templates com `localhost`, `127.0.0.1` ou `0.0.0.0`; URL com porta (`http://...:4000`); caminho em `/tmp`; `.listen(<número>)`; propriedade `port: <número>`.

**Exemplos de violação:** `kit-gates/violacoes/G11-*`.

### G12: só `api/src/repositories/` fala com o Prisma

**Motivação.** O worker de triagem criava o próprio `PrismaClient`, lendo `process.env.DATABASE_URL`, e repetia queries que já existiam nos repositórios. A G4 só protege `http/`; worker, serviços e integrações podiam continuar abrindo conexões por conta própria.

**O que barra:** qualquer import (inclusive `import type`) de `@prisma/client` em `api/src/` fora de `repositories/`.

**Exemplos de violação:** `kit-gates/violacoes/G12-*`.

### Como aplicar os exemplos das regras próprias

Os exemplos estão no formato do `kit-gates/`. Com o `git status` limpo e as dependências instaladas:

```bash
bash kit-gates/verificar.sh . "npm run gates" G11
bash kit-gates/verificar.sh . "npm run gates" G12
```

O kit copia cada `*.modelo` para o caminho indicado, roda os gates, confere a linha `G11 <arquivo>` (ou `G12`) e desfaz tudo. Para ver uma violação na mão:

```bash
cp kit-gates/violacoes/G11-a-url-fixa-na-api/arquivos/api/src/services/avisa-front.ts.modelo api/src/services/avisa-front.ts
npm run gates    # falha com "G11 api/src/services/avisa-front.ts ..."
rm api/src/services/avisa-front.ts
```

## Validar os próprios gates

Sempre que mexer em `eslint.config.mjs`, `.dependency-cruiser.cjs`, `scripts/eslint-balcao.mjs` ou `scripts/gates.mjs`:

```bash
bash kit-gates/verificar.sh . "npm run gates"
```

Todas as linhas precisam sair `barrada`. Uma opção errada pode desligar uma regra sem aviso, e os gates continuam passando.
