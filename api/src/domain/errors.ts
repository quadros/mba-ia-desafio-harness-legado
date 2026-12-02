// Erro de regra de negócio com o status e o código que a API devolve.
// Serviços lançam AppError; só api/src/http/ sabe transformá-lo em resposta HTTP.
export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message)
  }
}
