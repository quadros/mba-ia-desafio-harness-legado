import { AiClient } from '../integrations/ai-client'
import { TicketRepository } from '../repositories/ticket-repository'

const BATCH_SIZE = 10

export class TriageService {
  constructor(
    private tickets: TicketRepository,
    private ai: AiClient,
  ) {}

  // Classifica os chamados pendentes mais antigos. Falha da IA marca o chamado como "failed".
  async runOnce() {
    const pending = await this.tickets.findPendingTriage(BATCH_SIZE)
    for (const ticket of pending) {
      try {
        const result = await this.ai.classify(ticket)
        await this.tickets.update(ticket.id, { category: result.category, priority: result.priority, triageStatus: 'done' })
        console.log(`chamado ${ticket.id} triado: ${result.category}/${result.priority}`)
      } catch (err) {
        console.log(`falha na triagem do chamado ${ticket.id}: ${err instanceof Error ? err.message : String(err)}`)
        await this.tickets.update(ticket.id, { triageStatus: 'failed' })
      }
    }
  }
}
