#!/usr/bin/env node
// Gates do Balcão: roda TODAS as verificações (mesmo quando uma falha) e termina com
// uma linha por violação: "<ID> <arquivo> <detalhe>". Sai com 1 se houver qualquer violação.
//
//   node scripts/gates.mjs              todas as regras
//   node scripts/gates.mjs --only G1,G2 só as regras pedidas (o hook de pre-commit usa isto)
//
// Regras e ferramentas: docs/gates.md.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const MIN_NODE_MAJOR = 22
if (Number(process.versions.node.split('.')[0]) < MIN_NODE_MAJOR) {
  // As ferramentas (vitest, knip, depcruise) quebram com erro obscuro em Node antigo.
  console.error(`Gates: Node ${process.versions.node} encontrado; é preciso Node ${MIN_NODE_MAJOR} ou superior (veja .nvmrc).`)
  process.exit(1)
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT_DIR = path.join(ROOT, '.harness', 'gates')

// Sem dependências ou sem Prisma Client gerado, as ferramentas acusam erros falsos (ex.: G1 em
// "@prisma/client has no exported member"). Melhor parar com a instrução certa.
const missing = [
  ['node_modules/.bin/eslint', 'dependências da raiz'],
  ['api/node_modules/.bin/tsc', 'dependências de api/'],
  ['web/node_modules/.bin/tsc', 'dependências de web/'],
  ['api/node_modules/.prisma/client/schema.prisma', 'Prisma Client gerado'],
].filter(([file]) => !fs.existsSync(path.join(ROOT, file)))
if (missing.length) {
  console.error(`Gates: faltam ${missing.map(([, what]) => what).join(', ')}. Rode 'npm run setup' (ou 'npm run up') e tente de novo.`)
  process.exit(1)
}
const bin = (dir, name) => path.join(ROOT, dir, 'node_modules', '.bin', name)
const rel = (file) => path.relative(ROOT, path.resolve(ROOT, file)).split(path.sep).join('/')

function exec(cmd, args, cwd = ROOT) {
  return new Promise((resolve) => {
    let output = ''
    let stdout = ''
    const child = spawn(cmd, args, { cwd, env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' } })
    child.stdout.on('data', (chunk) => {
      stdout += chunk
      output += chunk
    })
    child.stderr.on('data', (chunk) => {
      output += chunk
    })
    child.on('error', (err) => resolve({ code: -1, stdout, output: `${output}${err.message}\n` }))
    child.on('close', (code) => resolve({ code, stdout, output }))
  })
}

function readJson(text) {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

// ---------- verificações ----------

async function typecheck(dir) {
  const { code, output } = await exec(bin(dir, 'tsc'), ['--noEmit', '--pretty', 'false', '-p', 'tsconfig.json'], path.join(ROOT, dir))
  const violations = []
  for (const line of output.split('\n')) {
    const match = line.match(/^(.+?)\(\d+,\d+\): error (TS\d+: .*)$/)
    if (match) violations.push({ rule: 'G1', file: rel(path.join(dir, match[1])), detail: match[2] })
    else if (/error TS\d+/.test(line)) violations.push({ rule: 'G1', file: `${dir}/tsconfig.json`, detail: line.trim() })
  }
  if (code !== 0 && violations.length === 0) violations.push({ rule: 'G1', file: `${dir}/`, detail: 'tsc falhou sem apontar arquivo (veja o log)' })
  return { output, violations }
}

const ESLINT_RULES = { 'balcao/env-fora-de-config': 'G5', 'balcao/endereco-fixo': 'G11' }

async function lint() {
  const { code, stdout, output } = await exec(bin('.', 'eslint'), ['api', 'web', '--max-warnings', '0', '--format', 'json'])
  const report = readJson(stdout)
  const violations = []
  for (const result of report ?? []) {
    for (const msg of result.messages) {
      violations.push({
        rule: ESLINT_RULES[msg.ruleId] ?? 'G2',
        file: rel(result.filePath),
        detail: `${msg.line ?? 0}:${msg.column ?? 0} ${msg.ruleId ?? 'eslint'}: ${msg.message}`,
      })
    }
  }
  if (!report || (code !== 0 && violations.length === 0)) {
    violations.push({ rule: 'G2', file: 'eslint.config.mjs', detail: 'eslint falhou sem relatório (veja o log)' })
  }
  return { output, violations }
}

async function unitTests() {
  const outFile = path.join(OUT_DIR, 'vitest.json')
  fs.rmSync(outFile, { force: true })
  const { code, output } = await exec(bin('api', 'vitest'), ['run', '--reporter=json', `--outputFile=${outFile}`], path.join(ROOT, 'api'))
  const report = fs.existsSync(outFile) ? readJson(fs.readFileSync(outFile, 'utf8')) : undefined
  const violations = []
  for (const file of report?.testResults ?? []) {
    if (file.status === 'passed') continue
    const failed = (file.assertionResults ?? []).filter((t) => t.status === 'failed').map((t) => t.fullName ?? t.title)
    const detail = failed.length ? `falhou: ${failed.join('; ')}` : (file.message || 'arquivo de teste falhou').split('\n')[0]
    violations.push({ rule: 'G3', file: rel(file.name), detail })
  }
  if (code !== 0 && violations.length === 0) {
    violations.push({ rule: 'G3', file: 'api/src/', detail: 'vitest falhou sem apontar arquivo (veja o log)' })
  }
  return { output, violations }
}

async function dependencies() {
  const { stdout, output } = await exec(bin('.', 'depcruise'), ['api/src', 'web/src', '--config', '.dependency-cruiser.cjs', '--output-type', 'json'])
  const report = readJson(stdout)
  const violations = []
  for (const v of report?.summary?.violations ?? []) {
    const rule = v.rule.name.split('-')[0]
    if (v.cycle?.length) {
      // Num ciclo, todos os arquivos dele aparecem na lista.
      const members = [v.from, ...v.cycle.map((c) => (typeof c === 'string' ? c : c.name))]
      const chain = members.join(' -> ')
      for (const file of new Set(members)) {
        if (file.startsWith('api/src/') || file.startsWith('web/src/')) violations.push({ rule, file, detail: `ciclo: ${chain}` })
      }
    } else {
      violations.push({ rule, file: v.from, detail: `importa ${v.to} (${v.rule.name})` })
    }
  }
  if (!report) violations.push({ rule: 'G4', file: '.dependency-cruiser.cjs', detail: 'dependency-cruiser falhou sem relatório (veja o log)' })
  return { output, violations }
}

const KNIP_KINDS = {
  files: 'arquivo sem uso',
  dependencies: 'dependência sem uso',
  devDependencies: 'dependência de dev sem uso',
  optionalPeerDependencies: 'peer dependency sem uso',
  unlisted: 'dependência não declarada',
  unresolved: 'import não resolvido',
  binaries: 'binário não declarado',
  exports: 'export sem uso',
  types: 'tipo exportado sem uso',
  nsExports: 'export sem uso (namespace)',
  nsTypes: 'tipo exportado sem uso (namespace)',
  enumMembers: 'membro de enum sem uso',
  classMembers: 'membro de classe sem uso',
  namespaceMembers: 'membro de namespace sem uso',
  duplicates: 'export duplicado',
}

async function deadCode(dir) {
  const { stdout, output } = await exec(bin('.', 'knip'), ['--directory', dir, '--reporter', 'json', '--no-progress', '--no-exit-code'])
  const report = readJson(stdout)
  const violations = []
  for (const issue of report?.issues ?? []) {
    const file = rel(path.join(dir, issue.file))
    for (const [kind, label] of Object.entries(KNIP_KINDS)) {
      for (const item of issue[kind] ?? []) {
        const name = Array.isArray(item) ? item.map((i) => i.name).join(', ') : item.name
        violations.push({ rule: 'G10', file, detail: kind === 'files' ? label : `${name} (${label})` })
      }
    }
  }
  if (!report) violations.push({ rule: 'G10', file: `${dir}/`, detail: 'knip falhou sem relatório (veja o log)' })
  return { output, violations }
}

const CHECKS = [
  { name: 'tipos-api', rules: ['G1'], tool: 'tsc (api)', run: () => typecheck('api') },
  { name: 'tipos-web', rules: ['G1'], tool: 'tsc (web)', run: () => typecheck('web') },
  { name: 'lint', rules: ['G2', 'G5', 'G11'], tool: 'eslint', run: lint },
  { name: 'testes', rules: ['G3'], tool: 'vitest (api)', run: unitTests },
  { name: 'dependencias', rules: ['G4', 'G6', 'G7', 'G8', 'G9', 'G12'], tool: 'dependency-cruiser', run: dependencies },
  { name: 'codigo-morto-api', rules: ['G10'], tool: 'knip (api)', run: () => deadCode('api') },
  { name: 'codigo-morto-web', rules: ['G10'], tool: 'knip (web)', run: () => deadCode('web') },
]

// ---------- execução ----------

function parseOnly(argv) {
  const index = argv.indexOf('--only')
  if (index === -1) return undefined
  return new Set((argv[index + 1] ?? '').split(',').map((r) => r.trim().toUpperCase()).filter(Boolean))
}

const only = parseOnly(process.argv.slice(2))
const selected = CHECKS.filter((check) => !only || check.rules.some((rule) => only.has(rule)))
if (selected.length === 0) {
  console.error(`Nenhuma verificação para --only ${[...only].join(',')}. Regras: G1 a G12.`)
  process.exit(2)
}

fs.mkdirSync(OUT_DIR, { recursive: true })
console.log(`Gates do Balcão: ${selected.map((c) => c.tool).join(', ')}`)

const started = Date.now()
const results = await Promise.all(
  selected.map(async (check) => {
    const t0 = Date.now()
    const result = await check.run()
    fs.writeFileSync(path.join(OUT_DIR, `${check.name}.log`), result.output)
    const violations = result.violations.filter((v) => !only || only.has(v.rule))
    return { check, violations, seconds: ((Date.now() - t0) / 1000).toFixed(1) }
  }),
)

for (const { check, violations, seconds } of results) {
  const status = violations.length ? `FALHOU (${violations.length})` : 'ok'
  console.log(`  [${check.rules.join(',')}] ${check.tool.padEnd(20)} ${status.padEnd(12)} ${seconds}s`)
}

const all = results.flatMap((r) => r.violations)
const ruleNumber = (rule) => Number(rule.slice(1))
all.sort((a, b) => ruleNumber(a.rule) - ruleNumber(b.rule) || a.file.localeCompare(b.file))

const total = ((Date.now() - started) / 1000).toFixed(1)
if (all.length === 0) {
  console.log(`\nGates passaram (${total}s).`)
  process.exit(0)
}

console.log(`\nViolações (${all.length}). Logs completos em .harness/gates/.`)
for (const v of all) console.log(`${v.rule} ${v.file}  ${v.detail}`)
console.log(`\nGates falharam (${total}s). Regras: docs/gates.md.`)
process.exit(1)
