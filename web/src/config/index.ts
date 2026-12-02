// Único lugar do front que lê import.meta.env. A URL da API vem do ambiente da cópia (npm run up).
export const API_URL: string = import.meta.env.VITE_API_URL || 'http://localhost:4000'
