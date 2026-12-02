import { describe, expect, it } from 'vitest'
import { SuggestionService } from './suggestion-service'
import { TicketService } from './ticket-service'
import { createAiClient } from '../integrations/ai-client'
import { UserRepository } from '../repositories/user-repository'

const tickets = {
  getById: async () => ({ id: 't1', title: 'Erro no login', description: 'Não entra', customerId: 'c1' }),
} as unknown as TicketService

function usersWith(name: string | null) {
  return { findById: async () => (name ? { name } : null) } as unknown as UserRepository
}

describe('SuggestionService', () => {
  it('recusa cliente', async () => {
    const service = new SuggestionService(tickets, usersWith('Maria'), createAiClient({ mode: 'fake' }))
    await expect(service.suggestReply({ id: 'c1', role: 'customer' }, 't1')).rejects.toMatchObject({ status: 403, code: 'forbidden' })
  })

  it('usa o nome do cliente, ou "cliente" se ele não existir', async () => {
    const ai = createAiClient({ mode: 'fake' })
    const agent = { id: 'a1', role: 'agent' as const }
    expect(await new SuggestionService(tickets, usersWith('Maria'), ai).suggestReply(agent, 't1')).toBe(
      'Olá, Maria! Recebemos o seu chamado "Erro no login" e a nossa equipe já está analisando.',
    )
    expect(await new SuggestionService(tickets, usersWith(null), ai).suggestReply(agent, 't1')).toContain('Olá, cliente!')
  })
})
