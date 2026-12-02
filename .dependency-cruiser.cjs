// Regras de dependência do Balcão (gates G4, G6, G7, G8, G9 e G12).
// O nome de cada regra começa pelo ID da invariante; o agregador (scripts/gates.mjs) usa esse prefixo.
// Rode pelos gates: npm run gates.

// Caminho de um pacote npm, resolvido (node_modules/x/...) ou não resolvido ("x").
const pkg = (names) => `(^|/node_modules/)(${names})(/|$)`

module.exports = {
  forbidden: [
    {
      name: 'G4-http-nao-acessa-banco',
      comment: 'Rotas e middlewares falam com serviços, nunca com o Prisma ou com repositórios.',
      severity: 'error',
      from: { path: '^api/src/http/' },
      to: { path: ['^api/src/repositories/', pkg('@prisma/client|\\.prisma')] },
    },
    {
      name: 'G6-servico-nao-conhece-http',
      comment: 'Serviços não importam express, multer nem nada de api/src/http/, nem só o tipo.',
      severity: 'error',
      from: { path: '^api/src/services/' },
      to: { path: ['^api/src/http/', pkg('express|multer|@types/express|@types/multer|express-serve-static-core|@types/express-serve-static-core')] },
    },
    {
      name: 'G7-openai-so-em-integrations',
      comment: 'O SDK da OpenAI só é importado em api/src/integrations/.',
      severity: 'error',
      from: { path: '^(api|web)/', pathNot: '^api/src/integrations/' },
      to: { path: pkg('openai') },
    },
    {
      name: 'G8-front-nao-importa-api',
      comment: 'O front não importa arquivos de api/, nem só o tipo. Declare o tipo em web/src/.',
      severity: 'error',
      from: { path: '^web/' },
      to: { path: '^api/' },
    },
    {
      name: 'G9-sem-ciclo',
      comment: 'Nenhum import circular (inclusive de tipo) em api/src/ e web/src/.',
      severity: 'error',
      from: { path: '^(api|web)/src/' },
      to: { circular: true },
    },
    {
      name: 'G12-prisma-so-em-repositories',
      comment: 'Só api/src/repositories/ fala com o Prisma; worker, serviços e rotas usam repositórios.',
      severity: 'error',
      from: { path: '^api/src/', pathNot: '^api/src/repositories/' },
      to: { path: pkg('@prisma/client|\\.prisma') },
    },
  ],
  options: {
    // Sem isto, imports só de tipo (import type) somem antes da análise e G6/G8 deixariam passar.
    tsPreCompilationDeps: true,
    doNotFollow: { path: 'node_modules' },
    moduleSystems: ['es6', 'cjs', 'tsd'],
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      extensions: ['.ts', '.tsx', '.d.ts', '.js', '.mjs', '.cjs', '.json'],
    },
  },
}
