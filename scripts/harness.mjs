#!/usr/bin/env node
// Sobe, derruba e mostra o estado de UMA cópia do Balcão: a worktree onde este arquivo está.
// Cada cópia tem as suas portas, o seu Postgres (projeto docker próprio), a sua pasta de anexos
// e os seus processos. Tudo que a cópia gera fica em .harness/ (fora do Git).
//
//   node scripts/harness.mjs setup    só dependências, Prisma Client e hook (não precisa de Docker)
//   node scripts/harness.mjs up       setup + sobe (ou reinicia) API, worker, front e banco
//   node scripts/harness.mjs down     derruba só o que esta cópia subiu
//   node scripts/harness.mjs status   mostra endereços e processos
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const API_DIR = path.join(ROOT, 'api')
const WEB_DIR = path.join(ROOT, 'web')
const STATE_DIR = path.join(ROOT, '.harness')
const STATE_FILE = path.join(STATE_DIR, 'state.json')
const LOG_DIR = path.join(STATE_DIR, 'logs')
const UPLOAD_DIR = path.join(STATE_DIR, 'uploads')

const HASH = createHash('sha1').update(ROOT).digest('hex')
const COPY_ID = `${slug(path.basename(ROOT))}-${HASH.slice(0, 6)}`
const PROJECT = `balcao-${COPY_ID}`

// Faixas de porta por serviço. O deslocamento inicial vem do caminho da cópia,
// para que duas worktrees tendam a cair em portas diferentes desde a primeira subida.
const PORT_BASE = { api: 4100, web: 5200, db: 15400 }
const PORT_SPAN = 500
const FORBIDDEN_PORTS = new Set([3000, 4000, 5173, 5432])
const MIN_NODE_MAJOR = 22

function slug(text) {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 20) || 'copia'
  )
}

function log(msg) {
  console.log(`[balcao] ${msg}`)
}

function fail(msg) {
  console.error(`[balcao] ERRO: ${msg}`)
  process.exit(1)
}

function run(cmd, args, { cwd = ROOT, env = {}, quiet = false, allowFail = false } = {}) {
  const result = spawnSync(cmd, args, {
    cwd,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    stdio: quiet ? 'pipe' : 'inherit',
  })
  if (result.status !== 0 && !allowFail) {
    if (quiet) process.stderr.write(`${result.stdout ?? ''}${result.stderr ?? ''}`)
    fail(`comando falhou: ${cmd} ${args.join(' ')} (em ${path.relative(ROOT, cwd) || '.'})`)
  }
  return result
}

// ---------- estado da cópia ----------

function readState() {
  try {
    const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
    return { ports: state.ports ?? {}, procs: state.procs ?? {} }
  } catch {
    return { ports: {}, procs: {} }
  }
}

function writeState(state) {
  fs.mkdirSync(STATE_DIR, { recursive: true })
  fs.writeFileSync(STATE_FILE, `${JSON.stringify({ copy: COPY_ID, project: PROJECT, ...state }, null, 2)}\n`)
}

// ---------- pré-requisitos ----------

function checkNode() {
  const major = Number(process.versions.node.split('.')[0])
  if (major < MIN_NODE_MAJOR) {
    fail(`Node ${process.versions.node} encontrado; o Balcão precisa do Node ${MIN_NODE_MAJOR} ou superior (veja .nvmrc).`)
  }
}

function checkDocker() {
  if (run('docker', ['info'], { quiet: true, allowFail: true }).status !== 0) {
    fail('Docker não está respondendo. Abra o Docker e rode de novo.')
  }
}

// ---------- dependências ----------

// npm ci respeita o package-lock.json como está. Só reinstala quando o lockfile muda.
function ensureDeps(dir) {
  const lock = path.join(dir, 'package-lock.json')
  if (!fs.existsSync(lock)) return
  const hash = createHash('sha256').update(fs.readFileSync(lock)).update(process.versions.node).digest('hex')
  const marker = path.join(dir, 'node_modules', '.balcao-lock-hash')
  if (fs.existsSync(marker) && fs.readFileSync(marker, 'utf8') === hash) return
  log(`instalando dependências em ${path.relative(ROOT, dir) || '.'} (npm ci)`)
  run('npm', ['ci', '--no-audit', '--no-fund'], { cwd: dir, quiet: true })
  fs.writeFileSync(marker, hash)
}

// ---------- portas ----------

function acceptsConnection(port, host) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host })
    const done = (value) => {
      socket.destroy()
      resolve(value)
    }
    socket.setTimeout(300, () => done(false))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })
}

function canListen(port) {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.once('error', () => resolve(false))
    server.listen({ port, host: '0.0.0.0', exclusive: true }, () => server.close(() => resolve(true)))
  })
}

async function isFree(port) {
  if ((await acceptsConnection(port, '127.0.0.1')) || (await acceptsConnection(port, '::1'))) return false
  return canListen(port)
}

async function pickPort(kind, preferred, taken) {
  if (preferred && !taken.has(preferred) && (await isFree(preferred))) return preferred
  const offset = parseInt(HASH.slice(0, 8), 16) % PORT_SPAN
  for (let i = 0; i < PORT_SPAN; i++) {
    const port = PORT_BASE[kind] + ((offset + i) % PORT_SPAN)
    if (FORBIDDEN_PORTS.has(port) || taken.has(port)) continue
    if (await isFree(port)) {
      if (preferred && preferred !== port) log(`porta ${preferred} (${kind}) ocupada; usando ${port}`)
      return port
    }
  }
  return fail(`nenhuma porta livre para ${kind} entre ${PORT_BASE[kind]} e ${PORT_BASE[kind] + PORT_SPAN}`)
}

// ---------- banco (docker compose por cópia) ----------

function compose(args, dbPort, opts = {}) {
  return run('docker', ['compose', '-p', PROJECT, '-f', path.join(ROOT, 'docker-compose.yml'), ...args], {
    ...opts,
    env: { BALCAO_DB_PORT: String(dbPort ?? 5432) },
  })
}

function runningDbPort() {
  const result = compose(['port', 'db', '5432'], undefined, { quiet: true, allowFail: true })
  const match = result.status === 0 && result.stdout.trim().match(/:(\d+)$/)
  return match ? Number(match[1]) : undefined
}

// ---------- configuração da API ----------

function parseEnv(text) {
  const values = {}
  for (const line of text.split('\n')) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/)
    if (match) values[match[1]] = match[2].trim()
  }
  return values
}

// Gera api/.env a partir do .env.example (ou do .env existente, preservando AI_MODE,
// OPENAI_API_KEY etc.) e sobrescreve só o que é da cópia: banco, porta, CORS e anexos.
function writeApiEnv(ports) {
  const file = path.join(API_DIR, '.env')
  const source = fs.existsSync(file) ? file : path.join(API_DIR, '.env.example')
  const values = {
    ...parseEnv(fs.readFileSync(source, 'utf8')),
    DATABASE_URL: `postgresql://balcao:balcao@localhost:${ports.db}/balcao`,
    DATABASE_URL_TEST: `postgresql://balcao:balcao@localhost:${ports.db}/balcao_test`,
    PORT: String(ports.api),
    CORS_ORIGIN: `http://localhost:${ports.web}`,
    UPLOAD_DIR,
  }
  const lines = Object.entries(values).map(([key, value]) => `${key}=${value}`)
  fs.writeFileSync(file, `# Gerado por npm run up para a cópia ${COPY_ID}. Banco, porta, CORS e anexos são reescritos a cada subida.\n${lines.join('\n')}\n`)
}

// ---------- processos ----------

function startedAt(pid) {
  const result = spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8' })
  return result.status === 0 ? result.stdout.trim() : ''
}

// O PID só é desta cópia se o processo ainda for o mesmo que a subida iniciou.
function isOurs(proc) {
  return Boolean(proc?.pid) && startedAt(proc.pid) !== '' && startedAt(proc.pid) === proc.started
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function stopProcesses(state) {
  for (const name of ['web', 'worker', 'api']) {
    const proc = state.procs[name]
    delete state.procs[name]
    if (!isOurs(proc)) continue
    // Cada processo foi iniciado como líder de grupo: o sinal vai para npm, tsx/vite e filhos.
    try {
      process.kill(-proc.pid, 'SIGTERM')
    } catch {
      continue
    }
    for (let i = 0; i < 50 && isOurs(proc); i++) await sleep(100)
    if (isOurs(proc)) {
      try {
        process.kill(-proc.pid, 'SIGKILL')
      } catch {
        // já saiu
      }
    }
    log(`${name} encerrado (pid ${proc.pid})`)
  }
}

function startProcess(name, cwd, script, env = {}) {
  const out = fs.openSync(path.join(LOG_DIR, `${name}.log`), 'w')
  const child = spawn('npm', ['run', script], {
    cwd,
    detached: true,
    stdio: ['ignore', out, out],
    env: { ...process.env, ...env },
  })
  child.unref()
  fs.closeSync(out)
  return { pid: child.pid, started: startedAt(child.pid) }
}

function logTail(name) {
  const file = path.join(LOG_DIR, `${name}.log`)
  if (!fs.existsSync(file)) return ''
  return fs.readFileSync(file, 'utf8').split('\n').slice(-20).join('\n')
}

async function waitFor(url, name, proc, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!isOurs(proc)) fail(`${name} saiu antes de responder. Últimas linhas de .harness/logs/${name}.log:\n${logTail(name)}`)
    try {
      const res = await fetch(url)
      if (res.ok) return
    } catch {
      // ainda subindo
    }
    await sleep(500)
  }
  fail(`${name} não respondeu em ${url}. Últimas linhas de .harness/logs/${name}.log:\n${logTail(name)}`)
}

// ---------- comandos ----------

function summary(ports) {
  return [
    `cópia:   ${COPY_ID}`,
    `API:     http://localhost:${ports.api}   (health: http://localhost:${ports.api}/api/health)`,
    `front:   http://localhost:${ports.web}`,
    `banco:   postgresql://balcao:balcao@localhost:${ports.db}/balcao   (docker compose -p ${PROJECT})`,
    `anexos:  ${UPLOAD_DIR}`,
    `logs:    ${LOG_DIR}`,
  ].join('\n')
}

// Deixa a cópia pronta para gates e testes unitários: dependências (npm ci), Prisma Client e hook.
// O npm 11 não roda o postinstall do @prisma/client sem aprovação, então o generate é explícito.
function prepare() {
  ensureDeps(ROOT)
  ensureDeps(API_DIR)
  ensureDeps(WEB_DIR)
  run('npx', ['prisma', 'generate'], { cwd: API_DIR, quiet: true })
  // Ativa o hook de pre-commit versionado (.githooks/) nesta cópia.
  run('git', ['config', 'core.hooksPath', '.githooks'], { quiet: true, allowFail: true })
}

async function setup() {
  checkNode()
  prepare()
  log('dependências instaladas, Prisma Client gerado e hook ativo. Gates: npm run gates. Ambiente completo: npm run up')
}

async function up() {
  checkNode()
  checkDocker()
  fs.mkdirSync(LOG_DIR, { recursive: true })
  fs.mkdirSync(UPLOAD_DIR, { recursive: true })
  const state = readState()

  // Subir de novo reinicia os processos desta cópia; banco e dados ficam.
  await stopProcesses(state)
  writeState(state)

  prepare()

  const db = runningDbPort() ?? (await pickPort('db', state.ports.db, new Set()))
  const api = await pickPort('api', state.ports.api, new Set([db]))
  const web = await pickPort('web', state.ports.web, new Set([db, api]))
  state.ports = { api, web, db }
  writeState(state)

  log(`subindo o Postgres (projeto ${PROJECT}, porta ${db})`)
  compose(['up', '-d', '--wait'], db, { quiet: true })

  writeApiEnv(state.ports)
  log('aplicando migrations e seed')
  run('npx', ['prisma', 'migrate', 'deploy'], { cwd: API_DIR, quiet: true })
  run('npm', ['run', 'seed'], { cwd: API_DIR, quiet: true })

  log('subindo API, worker e front')
  state.procs.api = startProcess('api', API_DIR, 'dev')
  writeState(state)
  await waitFor(`http://localhost:${api}/api/health`, 'api', state.procs.api)

  state.procs.worker = startProcess('worker', API_DIR, 'worker')
  state.procs.web = startProcess('web', WEB_DIR, 'dev', {
    BALCAO_WEB_PORT: String(web),
    VITE_API_URL: `http://localhost:${api}`,
  })
  writeState(state)
  await waitFor(`http://localhost:${web}/`, 'web', state.procs.web)
  await sleep(1500)
  if (!isOurs(state.procs.worker)) fail(`o worker caiu. Últimas linhas de .harness/logs/worker.log:\n${logTail('worker')}`)

  console.log(`\nBalcão no ar.\n${summary(state.ports)}\nPara derrubar: npm run down\n`)
}

async function down() {
  const state = readState()
  await stopProcesses(state)
  writeState(state)
  if (run('docker', ['info'], { quiet: true, allowFail: true }).status === 0) {
    compose(['down'], state.ports.db, { quiet: true })
    log(`Postgres da cópia parado (projeto ${PROJECT}; os dados ficam no volume)`)
  } else {
    log('Docker não respondeu; o Postgres desta cópia não foi parado')
  }
  log(`cópia ${COPY_ID} derrubada`)
}

function status() {
  const state = readState()
  if (!state.ports.api) {
    console.log(`cópia ${COPY_ID}: nunca subiu (rode npm run up)`)
    return
  }
  console.log(summary(state.ports))
  for (const name of ['api', 'worker', 'web']) {
    const proc = state.procs[name]
    console.log(`${name.padEnd(8)} ${isOurs(proc) ? `rodando (pid ${proc.pid})` : 'parado'}`)
  }
}

const commands = { setup, up, down, status }
const command = commands[process.argv[2]]
if (!command) fail('uso: node scripts/harness.mjs <setup|up|down|status>')
await command()
