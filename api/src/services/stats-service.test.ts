import { describe, expect, it } from 'vitest'
import { StatsService } from './stats-service'
import { TicketRepository } from '../repositories/ticket-repository'

describe('StatsService', () => {
  it('preenche zeros e agrupa sem triagem em untriaged', async () => {
    const tickets = {
      countGroups: async () => ({
        byStatus: [{ key: 'open', count: 2 }],
        byCategory: [
          { key: 'billing', count: 1 },
          { key: null, count: 3 },
        ],
        byPriority: [{ key: null, count: 4 }],
      }),
    } as unknown as TicketRepository

    expect(await new StatsService(tickets).summary()).toEqual({
      byStatus: { open: 2, in_progress: 0, resolved: 0 },
      byCategory: { billing: 1, technical: 0, account: 0, other: 0, untriaged: 3 },
      byPriority: { low: 0, medium: 0, high: 0, urgent: 0, untriaged: 4 },
    })
  })
})
