import { env } from '../config/env'
import { triageService } from '../services/container'

async function loop() {
  try {
    await triageService.runOnce()
  } catch (err) {
    console.log('erro no worker', err)
  }
  setTimeout(loop, env.TRIAGE_INTERVAL_MS)
}

console.log(`worker de triagem rodando a cada ${env.TRIAGE_INTERVAL_MS}ms`)
loop()
