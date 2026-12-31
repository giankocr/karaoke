'use client'
// Login con código de Supabase Auth, usando su API directamente.
import { useSyncExternalStore } from 'react'
import { API, ApiError, read, write } from './base.ts'

const AUTH = `${API.replace(/(\/functions\/v1)?\/karaoke$/, '')}/auth/v1`
const KEY = process.env.NEXT_PUBLIC_SUPABASE_KEY ?? 'local'
const STORE = 'karaoke:sesion'

type Session = { email: string; access: string; refresh: string; expires: number }
let memory = ''
const listeners = new Set<() => void>()

function current(): Session | null {
  try { return JSON.parse(read(STORE) || memory || 'null') } catch { return null }
}
function save(s: Session | null) {
  memory = s ? JSON.stringify(s) : ''
  write(STORE, memory)
  listeners.forEach((l) => l())
}
export const clearSession = () => save(null)

function subscribe(listener: () => void) {
  listeners.add(listener)
  addEventListener('storage', listener)
  return () => { listeners.delete(listener); removeEventListener('storage', listener) }
}
/** Correo de quien entró, o vacío. */
export const useSession = () => useSyncExternalStore(subscribe, () => current()?.email ?? '', () => '')

const MESSAGES: Record<string, string> = {
  otp_expired: 'Ese código no es correcto o ya venció.',
  over_email_send_rate_limit: 'Se enviaron muchos códigos. Espera un momento e intenta otra vez.',
  over_request_rate_limit: 'Demasiados intentos. Espera unos minutos.',
  email_address_invalid: 'Revisa el correo: no parece válido.',
  validation_failed: 'Revisa el correo: no parece válido.',
}

async function auth(path: string, body?: unknown, token = ''): Promise<any> {
  const res = await fetch(`${AUTH}/${path}`, {
    method: 'POST',
    headers: { apikey: KEY, 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body ?? {}), signal: AbortSignal.timeout(20000),
  }).catch(() => { throw new ApiError(0, 'Sin conexión. Revisa tu internet e intenta otra vez.') })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, MESSAGES[data.error_code] ?? 'No pudimos enviar o revisar el código. Intenta otra vez.')
  return data
}

function keep(data: any, email: string) {
  const s = { email: data.user?.email ?? email, access: data.access_token, refresh: data.refresh_token, expires: Date.now() + data.expires_in * 1000 }
  save(s)
  return s
}

/** Devuelve false si Supabase pidió esperar: el código anterior sigue sirviendo. */
export async function sendCode(email: string): Promise<boolean> {
  try { await auth('otp', { email, create_user: true }); return true } catch (e) {
    if ((e as ApiError).message === MESSAGES.over_email_send_rate_limit) return false
    throw e
  }
}
export const verifyCode = async (email: string, token: string) => { keep(await auth('verify', { type: 'email', email, token }), email) }

export function signOut() {
  const s = current()
  clearSession()
  if (s) auth('logout?scope=local', {}, s.access).catch(() => { /* la sesión ya se borró aquí */ })
}

let renewing: Promise<string> | null = null
export async function accessToken(): Promise<string> {
  const s = current()
  if (!s) return ''
  if (s.expires - Date.now() > 60000) return s.access
  renewing ??= auth('token?grant_type=refresh_token', { refresh_token: s.refresh })
    .then((d) => keep(d, s.email).access)
    .catch((e: ApiError) => {
      if (e.status >= 400 && e.status < 500 && e.status !== 429) {
        clearSession()
        throw new ApiError(401, 'Tu sesión venció. Entra otra vez con tu correo.')
      }
      throw e
    })
    .finally(() => { renewing = null })
  return renewing
}
