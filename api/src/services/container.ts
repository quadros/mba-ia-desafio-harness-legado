// Ponto único de montagem: liga configuração, repositórios e integrações aos serviços.
// A camada http/ e o worker usam só o que é exportado daqui.
import { env } from '../config/env'
import { createAiClient } from '../integrations/ai-client'
import { attachmentRepository } from '../repositories/attachment-repository'
import { pingDatabase } from '../repositories/prisma'
import { replyRepository } from '../repositories/reply-repository'
import { ticketRepository } from '../repositories/ticket-repository'
import { userRepository } from '../repositories/user-repository'
import { AttachmentService } from './attachment-service'
import { AuthService } from './auth-service'
import { HealthService } from './health-service'
import { StatsService } from './stats-service'
import { SuggestionService } from './suggestion-service'
import { TicketService } from './ticket-service'
import { TriageService } from './triage-service'

const ai = createAiClient({ mode: env.AI_MODE, apiKey: env.OPENAI_API_KEY })

export const ticketService = new TicketService(ticketRepository, replyRepository)
export const attachmentService = new AttachmentService(attachmentRepository, ticketService, env.UPLOAD_DIR)
export const authService = new AuthService(userRepository)
export const healthService = new HealthService(pingDatabase)
export const statsService = new StatsService(ticketRepository)
export const suggestionService = new SuggestionService(ticketService, userRepository, ai)
export const triageService = new TriageService(ticketRepository, ai)
