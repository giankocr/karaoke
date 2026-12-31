import { UserError } from './errors.ts'

/** El login se activa con el secreto LOGIN_REQUIRED=1, cuando ya hay un servicio de correo conectado. */
export const loginRequired = () => process.env.LOGIN_REQUIRED === '1'

function publicKey(): string {
  try {
    const key = Object.values(JSON.parse(process.env.SUPABASE_PUBLISHABLE_KEYS ?? '{}'))[0]
    if (typeof key === 'string') return key
  } catch { /* usa la clave anterior */ }
  return process.env.SUPABASE_ANON_KEY ?? ''
}

/** Exige una sesión de Supabase Auth con el correo confirmado. */
export async function checkLogin(req: Request): Promise<void> {
  if (!loginRequired()) return
  const denied = new UserError(401, 'Entra con tu correo para elegir canciones.')
  const authorization = req.headers.get('authorization') ?? ''
  if (!/^Bearer \S+$/i.test(authorization)) throw denied
  const down = new UserError(502, 'No pudimos revisar tu sesión. Intenta otra vez.')
  const res = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, {
    headers: { authorization, apikey: publicKey() }, signal: AbortSignal.timeout(8000),
  }).catch(() => { throw down })
  if (res.status >= 500 || res.status === 429) throw down
  const user: any = res.ok ? await res.json().catch(() => null) : null
  if (!user?.email || !user.email_confirmed_at) throw denied
}
