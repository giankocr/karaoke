'use client'
import { useEffect, useState, type FormEvent } from 'react'
import { sendCode, verifyCode } from '@/lib/session.ts'

export function Login() {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [fresh, setFresh] = useState(true)
  const [busy, setBusy] = useState(false)
  const [wait, setWait] = useState(0)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!wait) return
    const t = setTimeout(() => setWait(wait - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])

  async function run(action: () => Promise<unknown>) {
    setBusy(true); setError('')
    try { await action() } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const send = () => run(async () => { setFresh(await sendCode(email.trim())); setSent(true); setCode(''); setWait(60) })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (sent) run(() => verifyCode(email.trim(), code.trim()))
    else send()
  }

  return (
    <>
      <p>Necesitas una cuenta para crear una fiesta. Tus invitados no: entran solo con el código.</p>
      <form onSubmit={submit}>
        {sent ? (
          <>
            <p>{fresh
              ? `Enviamos un código a ${email.trim()}. Si no lo ves, revisa el correo no deseado.`
              : `Hay que esperar para enviar otro código. Si ya te llegó uno a ${email.trim()}, escríbelo aquí.`}</p>
            <label htmlFor="otp">Código</label>
            <div className="row">
              <input id="otp" key="otp" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required autoFocus
                inputMode="numeric" autoComplete="one-time-code" minLength={6} maxLength={10} />
              <button className="primary" disabled={busy}>{busy ? 'Revisando…' : 'Entrar'}</button>
            </div>
            <div className="row">
              <button type="button" className="plain" disabled={busy || wait > 0} onClick={send}>
                {wait ? `Enviar otro en ${wait} s` : 'Enviar otro código'}
              </button>
              <button type="button" className="plain" disabled={busy} onClick={() => { setSent(false); setError('') }}>Cambiar correo</button>
            </div>
          </>
        ) : (
          <>
            <label htmlFor="email">Tu correo</label>
            <div className="row">
              <input id="email" key="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={254}
                autoComplete="email" aria-describedby="email-help" />
              <button className="primary" disabled={busy}>{busy ? 'Enviando…' : 'Enviar código'}</button>
            </div>
            <p id="email-help" className="small help">Te llega un código para entrar. No necesitas contraseña.</p>
          </>
        )}
        <div aria-live="polite">{error && <p className="error">{error}</p>}</div>
      </form>
    </>
  )
}
