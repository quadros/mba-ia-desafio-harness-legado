import { z } from 'zod'

// Variável vazia no .env (ex.: OPENAI_API_KEY=) vale como ausente.
const emptyAsUndefined = (value: unknown) => (value === '' ? undefined : value)

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.preprocess(emptyAsUndefined, z.coerce.number().int().positive().default(4000)),
  JWT_SECRET: z.preprocess(emptyAsUndefined, z.string().default('dev-secret')),
  AI_MODE: z.preprocess(emptyAsUndefined, z.string().default('fake')),
  OPENAI_API_KEY: z.preprocess(emptyAsUndefined, z.string().optional()),
  UPLOAD_DIR: z.preprocess(emptyAsUndefined, z.string().default('/tmp/balcao/uploads')),
  CORS_ORIGIN: z.preprocess(emptyAsUndefined, z.string().default('http://localhost:5173')),
  TRIAGE_INTERVAL_MS: z.preprocess(emptyAsUndefined, z.coerce.number().int().positive().default(2000)),
})

export const env = schema.parse(process.env)
