// Imita Supabase Auth para probar en tu computadora: el código siempre es 123456.
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization' }
const reply = (status: number, body: unknown) => Response.json(body, { status, headers: CORS })

export async function fakeAuth(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  const path = new URL(req.url).pathname.replace('/auth/v1/', '')
  if (path === 'user') {
    const email = (req.headers.get('authorization') ?? '').match(/^Bearer local:(.+)$/)?.[1]
    return email ? reply(200, { email, email_confirmed_at: 'sí' }) : reply(403, {})
  }
  const body: any = await req.json().catch(() => ({}))
  const session = (email: string) => reply(200, { access_token: `local:${email}`, refresh_token: email, expires_in: 3600, user: { email } })
  if (path === 'otp') return reply(200, {})
  if (path === 'verify') return body.token === '123456' ? session(body.email) : reply(403, { error_code: 'otp_expired' })
  if (path === 'token') return session(body.refresh_token)
  return reply(200, {})
}
