// Regras de ESLint do harness do Balcão. O agregador de gates (scripts/gates.mjs)
// traduz cada uma para o ID da invariante: env-fora-de-config -> G5, endereco-fixo -> G11.

const ENV_MESSAGE = 'Leia variáveis de ambiente só em src/config/ e importe de lá (invariante G5).'

function propertyName(node) {
  if (!node.computed && node.property.type === 'Identifier') return node.property.name
  if (node.property.type === 'Literal') return String(node.property.value)
  if (node.property.type === 'TemplateLiteral' && node.property.expressions.length === 0) {
    return node.property.quasis[0].value.cooked
  }
  return undefined
}

// process, globalThis.process, global.process, window.process, import.meta
function isEnvHolder(node) {
  if (!node) return false
  if (node.type === 'Identifier') return node.name === 'process'
  if (node.type === 'MetaProperty') return node.meta.name === 'import' && node.property.name === 'meta'
  if (node.type === 'MemberExpression') return propertyName(node) === 'process'
  if (node.type === 'ChainExpression') return isEnvHolder(node.expression)
  return false
}

function patternTakesEnv(pattern) {
  return (
    pattern?.type === 'ObjectPattern' &&
    pattern.properties.some(
      (p) =>
        p.type === 'Property' &&
        ((p.key.type === 'Identifier' && !p.computed && p.key.name === 'env') || (p.key.type === 'Literal' && p.key.value === 'env')),
    )
  )
}

const PROCESS_MODULES = new Set(['process', 'node:process'])

const envForaDeConfig = {
  meta: {
    type: 'problem',
    docs: { description: 'process.env e import.meta.env só dentro de src/config/' },
    schema: [],
  },
  create(context) {
    const report = (node) => context.report({ node, message: ENV_MESSAGE })
    return {
      // process.env, process['env'], globalThis.process.env, import.meta.env, import.meta['env']
      MemberExpression(node) {
        if (propertyName(node) === 'env' && isEnvHolder(node.object)) report(node)
      },
      // const { env } = process / import.meta
      VariableDeclarator(node) {
        if (patternTakesEnv(node.id) && isEnvHolder(node.init)) report(node)
      },
      // ({ env } = process)
      AssignmentExpression(node) {
        if (patternTakesEnv(node.left) && isEnvHolder(node.right)) report(node)
      },
      // import { env } from 'node:process', import process from 'process'
      ImportDeclaration(node) {
        if (PROCESS_MODULES.has(node.source.value)) report(node)
      },
      // require('process'), import('node:process')
      CallExpression(node) {
        const arg = node.arguments[0]
        if (node.callee.type === 'Identifier' && node.callee.name === 'require' && arg?.type === 'Literal' && PROCESS_MODULES.has(arg.value)) {
          report(node)
        }
      },
      ImportExpression(node) {
        if (node.source.type === 'Literal' && PROCESS_MODULES.has(node.source.value)) report(node)
      },
    }
  },
}

// Endereços que prendem o Balcão a uma única cópia: host fixo, porta fixa ou pasta em /tmp.
const FIXED_HOST = /\b(localhost|127\.0\.0\.1|0\.0\.0\.0)\b/i
const TMP_PATH = /(^|[\s"'`=:])\/tmp(\/|$)/
const PORT_IN_URL = /:\d{2,5}(\/|$)/
const ADDRESS_MESSAGE = 'Endereço fixo (host, porta ou /tmp) fora de src/config/. Leia da configuração da cópia (regra G11).'

function checkText(context, node, text) {
  if (FIXED_HOST.test(text) || TMP_PATH.test(text) || (PORT_IN_URL.test(text) && /^\w+:\/\//.test(text))) {
    context.report({ node, message: ADDRESS_MESSAGE })
  }
}

const enderecoFixo = {
  meta: {
    type: 'problem',
    docs: { description: 'host, porta e pasta temporária só em src/config/' },
    schema: [],
  },
  create(context) {
    return {
      Literal(node) {
        if (typeof node.value === 'string') checkText(context, node, node.value)
      },
      TemplateElement(node) {
        checkText(context, node, node.value.cooked ?? node.value.raw)
      },
      // app.listen(4000), server.listen(4000, ...)
      CallExpression(node) {
        const callee = node.callee
        const arg = node.arguments[0]
        if (
          callee.type === 'MemberExpression' &&
          propertyName(callee) === 'listen' &&
          arg?.type === 'Literal' &&
          typeof arg.value === 'number'
        ) {
          context.report({ node: arg, message: ADDRESS_MESSAGE })
        }
      },
      // { port: 4000 }
      Property(node) {
        const key = node.key.type === 'Identifier' ? node.key.name : node.key.value
        if (typeof key === 'string' && /^port$/i.test(key) && node.value.type === 'Literal' && typeof node.value.value === 'number') {
          context.report({ node: node.value, message: ADDRESS_MESSAGE })
        }
      },
    }
  },
}

export default {
  meta: { name: 'balcao' },
  rules: {
    'env-fora-de-config': envForaDeConfig,
    'endereco-fixo': enderecoFixo,
  },
}
