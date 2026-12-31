export const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/karaoke'

export const read = (key: string) => { try { return localStorage.getItem(key) ?? '' } catch { return '' } }
export const write = (key: string, value: string) => { try { localStorage.setItem(key, value) } catch { /* modo privado */ } }

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}
