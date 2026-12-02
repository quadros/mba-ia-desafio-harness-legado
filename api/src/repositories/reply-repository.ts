import { Prisma } from '@prisma/client'
import { prisma } from './prisma'

const withAuthor = { author: { select: { id: true, name: true, role: true } } } satisfies Prisma.ReplyInclude

export type ReplyWithAuthor = Prisma.ReplyGetPayload<{ include: typeof withAuthor }>

export interface ReplyRepository {
  create(data: { ticketId: string; authorId: string; body: string }): Promise<ReplyWithAuthor>
}

class PrismaReplyRepository implements ReplyRepository {
  create(data: { ticketId: string; authorId: string; body: string }) {
    return prisma.reply.create({ data, include: withAuthor })
  }
}

export const replyRepository = new PrismaReplyRepository()
