import { describe, expect, it } from 'vitest'
import { TriageService } from './triage-service'
import { createAiClient } from '../integrations/ai-client'
import { Ticket } from '../domain/ticket'
import { TicketRepository, TicketUpdate } from '../repositories/ticket-repository'

function pendingTicket(id: string, title: string, description: string): Ticket {
  const now = new Date()
  return {
    id,
    title,
    description,
    status: 'open',
    category: null,
    priority: null,
    triageStatus: 'pending',
    customerId: 'c1',
    assigneeId: null,
    createdAt: now,
    updatedAt: now,
  }
}

describe('TriageService', () => {
  it('classifica os pendentes e marca falha da IA como failed', async () => {
    const updates: Record<string, TicketUpdate> = {}
    const tickets = {
      findPendingTriage: async () => [
        pendingTicket('t1', 'Fatura em dobro, urgente', 'Paguei duas vezes a mesma fatura.'),
        pendingTicket('t2', 'Teste [falha-ia]', 'qualquer descrição aqui'),
      ],
      update: async (id: string, data: TicketUpdate) => {
        updates[id] = data
        return pendingTicket(id, '', '')
      },
    } as unknown as TicketRepository

    await new TriageService(tickets, createAiClient({ mode: 'fake' })).runOnce()

    expect(updates.t1).toEqual({ category: 'billing', priority: 'urgent', triageStatus: 'done' })
    expect(updates.t2).toEqual({ triageStatus: 'failed' })
  })
})
