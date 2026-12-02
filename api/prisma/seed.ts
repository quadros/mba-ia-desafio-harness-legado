import { Prisma, PrismaClient, Role } from '@prisma/client'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

// A seed roda a cada `npm run up`, então precisa ser idempotente:
// as contas são garantidas por e-mail (senha e papel voltam ao padrão) e
// cada chamado de exemplo só é criado se ainda não existir para o cliente.
async function upsertUser(input: { name: string; email: string; password: string; role: Role }) {
  const data = { name: input.name, passwordHash: await bcrypt.hash(input.password, 10), role: input.role }
  return prisma.user.upsert({ where: { email: input.email }, update: data, create: { ...data, email: input.email } })
}

async function createTicketOnce(args: Prisma.TicketCreateArgs) {
  const { title, customerId } = args.data as Prisma.TicketUncheckedCreateInput
  const existing = await prisma.ticket.findFirst({ where: { title, customerId } })
  if (existing) return existing
  return prisma.ticket.create(args)
}

async function main() {
  const admin = await upsertUser({ name: 'Admin', email: 'admin@balcao.dev', password: 'Admin@123', role: 'admin' })

  const agent = await upsertUser({ name: 'Ana Atendente', email: 'agente@balcao.dev', password: 'Agente@123', role: 'agent' })

  const customer = await upsertUser({ name: 'Carlos Cliente', email: 'cliente@balcao.dev', password: 'Cliente@123', role: 'customer' })

  await createTicketOnce({
    data: {
      title: 'Não consigo emitir a segunda via do boleto',
      description: 'Quando clico em segunda via aparece uma tela em branco. Preciso pagar até sexta.',
      customerId: customer.id,
    },
  })

  await createTicketOnce({
    data: {
      title: 'Erro ao salvar o perfil',
      description: 'Ao alterar o telefone no perfil aparece a mensagem "erro inesperado".',
      status: 'in_progress',
      category: 'technical',
      priority: 'medium',
      triageStatus: 'done',
      customerId: customer.id,
      assigneeId: agent.id,
      replies: {
        create: [{ authorId: agent.id, body: 'Oi, Carlos! Já estamos olhando o problema.' }],
      },
    },
  })

  await createTicketOnce({
    data: {
      title: 'Dúvida sobre troca de senha',
      description: 'Qual o tamanho mínimo de senha que o sistema aceita?',
      status: 'resolved',
      category: 'account',
      priority: 'low',
      triageStatus: 'done',
      customerId: customer.id,
      assigneeId: agent.id,
      replies: {
        create: [
          { authorId: agent.id, body: 'A senha precisa ter pelo menos 8 caracteres.' },
          { authorId: customer.id, body: 'Obrigado!' },
        ],
      },
    },
  })

  console.log(`seed ok: ${admin.email}, ${agent.email}, ${customer.email}`)
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
