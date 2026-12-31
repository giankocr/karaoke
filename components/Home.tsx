'use client'
import { useRouter } from 'next/navigation'
import { useEffect, useState, type FormEvent } from 'react'
import { api, guestPath, saveHost, screenPath } from '@/lib/client.ts'
import { signOut, useSession } from '@/lib/session.ts'
import { Login } from './Login.tsx'

export function Home() {
  const router = useRouter()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [login, setLogin] = useState<boolean | null>(null)
  const email = useSession()

  // Si no hay respuesta se muestra el PIN; el servidor decide de todos modos.
  useEffect(() => {
    api<{ loginRequired: boolean }>('').then((r) => setLogin(r.loginRequired), () => setLogin(false))
  }, [])

  function join(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const code = String(new FormData(e.currentTarget).get('code')).replace(/[^a-z0-9]/gi, '').toUpperCase()
    if (code) router.push(guestPath(code))
  }

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setBusy(true); setError('')
    try {
      const made = await api<{ code: string; hostToken: string }>('', '', {
        method: 'POST', body: { name: form.get('name'), code: form.get('newcode'), pin: form.get('pin') }, login: true,
      })
      saveHost(made.code, made.hostToken)
      router.push(screenPath(made.code))
    } catch (err) {
      setError((err as Error).message); setBusy(false)
    }
  }

  return (
    <main className="home">
      <h1 className="lyric" data-text="¿Quién canta ahora?">¿Quién canta ahora?</h1>
      <form onSubmit={join} className="join">
        <label htmlFor="code">Código de la fiesta</label>
        <div className="row">
          <input id="code" name="code" className="code" required maxLength={16} autoComplete="off"
            autoCapitalize="characters" spellCheck={false} />
          <button className="primary">Entrar</button>
        </div>
      </form>
      <details className="create">
        <summary>Organizar una fiesta</summary>
        {login === null ? <p>Cargando…</p> : login && !email ? <Login /> : <form onSubmit={create}>
          {login && <p className="small session">Entraste como {email}. <button type="button" className="plain" onClick={signOut}>Salir</button></p>}
          <label htmlFor="name">Nombre de la fiesta</label>
          <input id="name" name="name" required maxLength={60} />
          <label htmlFor="newcode">Código para entrar (opcional)</label>
          <input id="newcode" name="newcode" maxLength={16} autoComplete="off" autoCapitalize="characters" spellCheck={false}
            aria-describedby="newcode-help" />
          <p id="newcode-help" className="small help">De 4 a 12 letras o números. Si lo dejas vacío, creamos uno.</p>
          {!login && <>
            <label htmlFor="pin">PIN de organizador</label>
            <input id="pin" name="pin" type="password" autoComplete="off" />
          </>}
          <button className="primary" disabled={busy}>{busy ? 'Creando…' : 'Crear y abrir la pantalla'}</button>
          {error && <p role="alert" className="error">{error}</p>}
        </form>}
      </details>
    </main>
  )
}
