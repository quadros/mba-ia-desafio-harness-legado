import { GroupCount, TicketRepository } from '../repositories/ticket-repository'

function tally(initial: Record<string, number>, rows: GroupCount[]) {
  const counts = { ...initial }
  for (const row of rows) counts[row.key || 'untriaged'] = row.count
  return counts
}

export class StatsService {
  constructor(private tickets: TicketRepository) {}

  async summary() {
    const counts = await this.tickets.countGroups()
    return {
      byStatus: tally({ open: 0, in_progress: 0, resolved: 0 }, counts.byStatus),
      byCategory: tally({ billing: 0, technical: 0, account: 0, other: 0, untriaged: 0 }, counts.byCategory),
      byPriority: tally({ low: 0, medium: 0, high: 0, urgent: 0, untriaged: 0 }, counts.byPriority),
    }
  }
}
