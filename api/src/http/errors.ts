import { NextFunction, Request, Response } from 'express'
import { AppError } from '../domain/errors'
import { AuthedRequest } from './middlewares/auth'

export function asyncHandler(fn: (req: AuthedRequest, res: Response, next: NextFunction) => Promise<unknown>) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req as AuthedRequest, res, next).catch(next)
  }
}

export function notFoundHandler(_req: Request, res: Response) {
  res.status(404).json({ error: 'not_found', message: 'Rota não encontrada' })
}

// O Express só reconhece o handler de erro pela assinatura com 4 parâmetros.
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: err.code, message: err.message })
  }
  const details = err as { name?: unknown; type?: unknown; message?: unknown }
  if (details.name === 'MulterError') {
    return res.status(422).json({ error: 'validation_error', message: details.message })
  }
  if (details.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'bad_request', message: 'JSON inválido' })
  }
  console.log('erro inesperado', err)
  res.status(500).json({ error: 'internal_error', message: 'Erro interno' })
}
