'use client'
import Link from 'next/link'
import QRCode from 'qrcode'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, BASE, guestPath, hostToken, useCode, useParty } from '@/lib/client.ts'
import type { PartyState } from '@/supabase/functions/karaoke/types.ts'
import { NoParty } from './Guest.tsx'

const INTRO_MS = 6000

let ytReady: Promise<any> | undefined
function loadYouTube(): Promise<any> {
  return ytReady ??= new Promise((resolve, reject) => {
    const w = window as any
    if (w.YT?.Player) return resolve(w.YT)
    w.onYouTubeIframeAPIReady = () => resolve(w.YT)
    const s = document.createElement('script')
    s.src = 'https://www.youtube.com/iframe_api'
    s.onerror = () => { ytReady = undefined; s.remove(); reject(new Error('No se pudo cargar YouTube.')) }
    document.head.append(s)
  })
}

export function ScreenPage() {
  const code = useCode()
  if (code === null) return <main className="center" />
  return code ? <Screen code={code} /> : <NoParty />
}

function Screen({ code }: { code: string }) {
  const { party, error, apply } = useParty(code, 3000)
  const [player, setPlayer] = useState<any>(null)
  const [phase, setPhase] = useState<'off' | 'starting' | 'on'>('off')
  const [intro, setIntro] = useState(false)
  const [problem, setProblem] = useState('')
  const [join, setJoin] = useState({ qr: '', host: '' })
  const [copied, setCopied] = useState('')
  const mount = useRef<HTMLDivElement>(null)
  const moving = useRef(false)
  const current = party?.current ?? null
  const currentRef = useRef(current)
  currentRef.current = current

  const next = useCallback(async (from: number | null, skipped: boolean) => {
    if (moving.current) return
    moving.current = true
    try {
      apply(await api<PartyState>(`/${code}/siguiente`, code, { method: 'POST', body: { from, skipped } }))
      setProblem('')
    } catch (e) { setProblem((e as Error).message) } finally { moving.current = false }
  }, [apply, code])

  useEffect(() => {
    QRCode.toString(`${location.origin}${BASE}${guestPath(code)}`, { type: 'svg', margin: 2 })
      .then((qr) => setJoin({ qr, host: location.host + BASE }))
  }, [code])

  async function start() {
    setPhase('starting'); setProblem('')
    try {
      const YT = await loadYouTube()
      const target = document.createElement('div')
      mount.current!.replaceChildren(target)
      const ready = new YT.Player(target, {
        width: '100%', height: '100%',
        playerVars: { autoplay: 1, playsinline: 1, rel: 0, origin: location.origin },
        events: {
          onReady: () => { setPlayer(ready); setPhase('on') },
          onStateChange: (e: any) => {
            // Se ignora el final de un video que ya no es el actual.
            const song = currentRef.current
            if (e.data === YT.PlayerState.ENDED && song && e.target.getVideoData?.().video_id === song.videoId) next(song.id, false)
          },
          onError: () => {
            const song = currentRef.current
            if (!song) return
            setProblem(`YouTube no deja reproducir “${song.title}”. Pasamos a la siguiente.`)
            setTimeout(() => next(song.id, true), 5000)
          },
        },
      })
    } catch (e) { setProblem((e as Error).message); setPhase('off') }
  }

  // Presenta a quien canta y luego arranca el video.
  const songId = current?.id ?? null
  useEffect(() => {
    if (!player) return
    player.stopVideo()
    const song = currentRef.current
    if (!song) { setIntro(false); return }
    setIntro(true)
    const t = setTimeout(() => { setIntro(false); player.loadVideoById(song.videoId) }, INTRO_MS)
    return () => clearTimeout(t)
  }, [player, songId])

  // Si no suena nada y hay alguien en la fila, arranca.
  const waiting = party?.queue[0]?.id
  useEffect(() => {
    if (player && party?.isHost && !party.current && waiting) next(null, false)
  }, [player, party, waiting, next])

  if (error?.status === 404) return <NoParty />
  if (!party) return <main className="center"><p role="status">{error ? error.message : 'Preparando la pantalla…'}</p></main>
  if (!party.isHost) {
    return (
      <main className="center">
        <h1>Esta pantalla es de quien organiza</h1>
        <p>Ábrela en el navegador donde se creó la fiesta, o usa ahí “Copiar enlace de control”.</p>
        <Link className="button" href={guestPath(code)}>Ir a elegir canciones</Link>
      </main>
    )
  }

  async function copyControl() {
    try {
      await navigator.clipboard.writeText(`${location.origin}${BASE}${guestPath(code)}#control=${hostToken(code)}`)
      setCopied('Enlace copiado')
    } catch { setCopied('No se pudo copiar') }
    setTimeout(() => setCopied(''), 3000)
  }

  const showVideo = phase === 'on' && !!current && !intro
  return (
    <div className="tv">
      <div className="stage">
        <div className="player" ref={mount} style={{ visibility: showVideo ? 'visible' : 'hidden' }} />
        {!showVideo && (
          <div className="card">
            {phase !== 'on' ? <>
              <h1>{party.name}</h1>
              <button className="primary big" onClick={start} disabled={phase === 'starting'}>
                {phase === 'starting' ? 'Abriendo YouTube…' : 'Empezar el karaoke'}
              </button>
            </> : current ? <>
              <p>Ahora canta</p>
              <h1 key={current.id} className="lyric" data-text={current.singer}>{current.singer}</h1>
              <p className="song">{current.title}</p>
            </> : <>
              <h1>¿Quién se anima?</h1>
              <p>Escanea el código y elige la primera canción.</p>
            </>}
          </div>
        )}
      </div>
      <aside>
        <div className="qr" role="img" aria-label={`Código QR para entrar a la fiesta ${code}`} dangerouslySetInnerHTML={{ __html: join.qr }} />
        <p className="small">Escanea o entra a {join.host}</p>
        <p className={code.length > 8 ? "code long" : "code"}>{code}</p>
        <h2>Siguen</h2>
        {party.queue.length === 0 ? <p>La fila está vacía.</p> : (
          <ol className="queue">
            {party.queue.slice(0, 5).map((s, i) => (
              <li key={s.id}><span className="num">{i + 1}</span><div><p className="singer">{s.singer}</p><p className="title">{s.title}</p></div></li>
            ))}
          </ol>
        )}
        {party.queue.length > 5 && <p>y {party.queue.length - 5} más</p>}
      </aside>
      <footer>
        <p className="onair" role="status">{problem || error?.message || (current ? `${current.singer}: ${current.title}` : party.name)}</p>
        <a className="button" href={`${BASE}${guestPath(code)}`} target="_blank" rel="noreferrer">Administrar fila</a>
        <button onClick={copyControl}>{copied || 'Copiar enlace de control'}</button>
        <button onClick={() => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.()}>Pantalla completa</button>
        <button disabled={!current} onClick={() => current && next(current.id, true)}>Saltar canción</button>
      </footer>
    </div>
  )
}
