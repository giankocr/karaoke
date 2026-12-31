'use client'
import Link from 'next/link'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { videoIdFromText } from '@/supabase/functions/karaoke/link.ts'
import { api, clock, savedName, screenPath, useCode, useParty, write } from '@/lib/client.ts'
import type { Found, PartyState, Song, Status } from '@/supabase/functions/karaoke/types.ts'

const LABELS: Record<Status, string> = { queued: 'En fila', done: 'Cantada', skipped: 'Saltada', removed: 'Quitada' }

export function GuestPage() {
  const code = useCode()
  if (code === null) return <main className="center" />
  return code ? <Guest code={code} /> : <NoParty />
}

function Guest({ code }: { code: string }) {
  const { party, error, refresh, apply } = useParty(code, 5000)
  const [name, setName] = useState('')
  const [text, setText] = useState('')
  const [videos, setVideos] = useState<Found[] | null>(null)
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null)
  const nameInput = useRef<HTMLInputElement>(null)

  useEffect(() => { setName(savedName()) }, [])

  if (error?.status === 404) return <NoParty />
  if (!party) return <main className="center"><p role="status">{error ? error.message : 'Entrando a la fiesta…'}</p></main>

  const fail = (e: unknown) => setNotice({ text: (e as Error).message, bad: true })

  const isLink = videoIdFromText(text) !== null

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (isLink) return add(text, 'form')
    setBusy('form'); setNotice(null)
    try {
      setVideos((await api<{ videos: Found[] }>(`/${code}/buscar?q=${encodeURIComponent(text)}`, code)).videos)
    } catch (err) { setVideos(null); fail(err) } finally { setBusy('') }
  }

  async function add(link: string, button: string) {
    if (!name.trim()) {
      setNotice({ text: 'Escribe tu nombre para saber quién canta.', bad: true })
      nameInput.current?.focus()
      return
    }
    setBusy(button); setNotice(null)
    try {
      const { title, position } = await api<{ title: string; position: number }>(`/${code}/canciones`, code, {
        method: 'POST', body: { singer: name, link },
      })
      setNotice({ text: `Listo, ${name.trim()}. “${title}” quedó en el puesto ${position}.` })
      setText(''); setVideos(null)
      await refresh()
    } catch (err) { fail(err) } finally { setBusy('') }
  }

  async function remove(song: Song) {
    if (!confirm(`¿Quitar “${song.title}” de ${song.singer}?`)) return
    try { await api(`/${code}/canciones/${song.id}`, code, { method: 'DELETE' }) } catch (err) { fail(err) }
    refresh()
  }

  async function change(song: Song, body: { status: Status } | { before: number | null }) {
    setBusy('queue'); setNotice(null)
    try {
      apply(await api<PartyState>(`/${code}/canciones/${song.id}`, code, { method: 'POST', body }))
    } catch (err) { fail(err); refresh() } finally { setBusy('') }
  }

  const picker = (song: Song, status: Status) => (
    <select value={status} disabled={busy === 'queue'} aria-label={`Estado de ${song.title}, de ${song.singer}`}
      onChange={(e) => change(song, { status: e.target.value as Status })}>
      {Object.entries(LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select>
  )

  async function next(skipped: boolean) {
    setBusy('next')
    try {
      apply(await api<PartyState>(`/${code}/siguiente`, code, {
        method: 'POST', body: { from: party!.current?.id ?? null, skipped },
      }))
    } catch (err) { fail(err) } finally { setBusy('') }
  }

  return (
    <div className="guest">
      <header>
        <div className="bar"><strong>{party.name}</strong><span className="code">{party.code}</span></div>
        {party.current
          ? <><p className="small">Cantando</p><p className="now">{party.current.singer}</p><p className="song">{party.current.title}</p></>
          : <p className="now">El escenario está libre</p>}
        {party.isHost && (
          <div className="row host">
            {party.current && <button disabled={busy === 'next'} onClick={() => next(false)}>Ya cantó</button>}
            {party.current && <button disabled={busy === 'next'} onClick={() => next(true)}>Saltar canción</button>}
            <Link className="button" href={screenPath(code)}>Abrir pantalla</Link>
          </div>
        )}
      </header>
      <main>
        <section>
          <label htmlFor="singer">¿Quién canta?</label>
          <input id="singer" ref={nameInput} value={name} maxLength={40} placeholder="Tu nombre" autoComplete="given-name"
            onChange={(e) => { setName(e.target.value); write('karaoke:nombre', e.target.value) }} />
          <form onSubmit={submit}>
            <label htmlFor="song">Canción, artista o enlace</label>
            <div className="row">
              <input id="song" value={text} onChange={(e) => setText(e.target.value)} required maxLength={1000}
                autoComplete="off" spellCheck={false} aria-describedby="help" />
              <button className="primary" disabled={!!busy}>
                {busy === 'form' ? (isLink ? 'Agregando…' : 'Buscando…') : isLink ? 'Agregar' : 'Buscar'}
              </button>
            </div>
            <p id="help" className="small help">
              También puedes pegar un enlace de <a href="https://www.youtube.com/results?search_query=karaoke" target="_blank" rel="noreferrer">YouTube</a>.
            </p>
          </form>
          <div aria-live="polite">
            {notice && <p className={notice.bad ? 'error' : 'ok'}>{notice.text}</p>}
            {error && <p className="error">{error.message}</p>}
          </div>
          {videos?.length === 0 && <p>No encontré versiones para esa búsqueda. Prueba con el artista y el título.</p>}
          {!!videos?.length && (
            <ul className="results">
              {videos.map((v) => (
                <li key={v.id}>
                  <img src={`https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`} alt="" width={320} height={180} loading="lazy" />
                  <div>
                    <p className="title">{v.title}</p>
                    <p className="small">{[v.channel, clock(v.seconds)].filter(Boolean).join(', ')}</p>
                    <button className="primary" disabled={!!busy} aria-label={`Agregar ${v.title}`} onClick={() => add(`https://youtu.be/${v.id}`, v.id)}>
                      {busy === v.id ? 'Agregando…' : 'Agregar'}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section>
          <h2>Siguen en la fila</h2>
          {party.queue.length === 0
            ? <p>No hay nadie en espera. Busca una canción y sé quien sigue.</p>
            : <ol className="queue">
                {party.queue.map((s, i) => (
                  <li key={s.id} className={s.mine ? 'mine' : ''}>
                    <span className="num">{i + 1}</span>
                    <div><p className="singer">{s.singer}</p><p className="title">{s.title}</p></div>
                    {party.isHost ? (
                      <div className="manage">
                        <button disabled={i === 0 || busy === 'queue'} aria-label={`Subir ${s.title} de ${s.singer}`}
                          onClick={() => change(s, { before: party.queue[i - 1].id })}>Subir</button>
                        <button disabled={i === party.queue.length - 1 || busy === 'queue'} aria-label={`Bajar ${s.title} de ${s.singer}`}
                          onClick={() => change(s, { before: party.queue[i + 2]?.id ?? null })}>Bajar</button>
                        {picker(s, 'queued')}
                      </div>
                    ) : s.mine &&
                      <button className="quiet" aria-label={`Quitar ${s.title} de ${s.singer}`} onClick={() => remove(s)}>Quitar</button>}
                  </li>
                ))}
              </ol>}
        </section>
        {party.history.length > 0 && (
          <section>
            <h2>Ya pasaron</h2>
            <ul className="queue past">
              {party.history.map((s) => (
                <li key={s.id} className={s.mine ? 'mine' : ''}>
                  <div><p className="singer">{s.singer}</p><p className="title">{s.title}</p></div>
                  {party.isHost ? picker(s, s.status) : <span className="small">{LABELS[s.status]}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
  )
}

export function NoParty() {
  return (
    <main className="center">
      <h1>No hay una fiesta activa con ese código</h1>
      <p>Revisa el código en la pantalla. Las fiestas se cierran solas a las 48 horas.</p>
      <Link className="button" href="/">Escribir otro código</Link>
    </main>
  )
}
