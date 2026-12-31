'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { PartyState } from '../supabase/functions/karaoke/types.ts'

export const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/karaoke'

export const guestPath = (code: string) => `/f/?c=${code}`
export const screenPath = (code: string) => `/tv/?c=${code}`

/** Código de la fiesta en la dirección (?c=…); null mientras la página se hidrata. */
export function useCode() {
  const [code, setCode] = useState<string | null>(null)
  useEffect(() => {
    setCode((new URLSearchParams(location.search).get('c') ?? '').replace(/[^a-z0-9]/gi, '').toUpperCase())
  }, [])
  return code
}

const read = (key: string) => { try { return localStorage.getItem(key) ?? '' } catch { return '' } }
export const write = (key: string, value: string) => { try { localStorage.setItem(key, value) } catch { /* modo privado */ } }
export const savedName = () => read('karaoke:nombre')
export const saveHost = (code: string, token: string) => write(`karaoke:host:${code}`, token)
export const hostToken = (code: string) => read(`karaoke:host:${code}`)

let memoryGuest = ''
function guestToken() {
  const saved = read('karaoke:invitado') || memoryGuest
  if (saved) return saved
  // getRandomValues funciona también por http en la red local; randomUUID no.
  memoryGuest = Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => b.toString(16).padStart(2, '0')).join('')
  write('karaoke:invitado', memoryGuest)
  return memoryGuest
}

/** Guarda el permiso de organizador que viene en el enlace (#control=…) y lo borra de la barra. */
export function takeHostFromLink(code: string) {
  const token = new URLSearchParams(location.hash.slice(1)).get('control')
  if (!token) return
  saveHost(code, token)
  history.replaceState(null, '', location.pathname + location.search)
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

export async function api<T>(path: string, code = '', init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`${API}/fiestas${path}`, {
    method: init.method ?? 'GET',
    headers: {
      'x-guest': guestToken(), 'x-host': code ? hostToken(code) : '',
      ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(20000),
  }).catch(() => { throw new ApiError(0, 'Sin conexión. Revisa tu internet e intenta otra vez.') })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'Algo falló. Intenta otra vez.')
  return data as T
}

export function useParty(code: string, everyMs: number) {
  const [party, setParty] = useState<PartyState | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const turn = useRef(0)

  // Un sondeo que salió antes que un cambio no debe pisar el resultado de ese cambio.
  const apply = useCallback((next: PartyState) => { turn.current++; setParty(next); setError(null) }, [])
  const refresh = useCallback(async () => {
    const mine = ++turn.current
    try {
      const next = await api<PartyState>(`/${code}`, code)
      if (mine === turn.current) { setParty(next); setError(null) }
    } catch (e) {
      if (mine === turn.current) setError(e as ApiError)
      return (e as ApiError).status !== 404
    }
    return true
  }, [code])

  useEffect(() => {
    takeHostFromLink(code)
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    let running = false
    const loop = async () => {
      if (running || stopped) return
      running = true
      clearTimeout(timer)
      const alive = await refresh()
      running = false
      if (alive && !stopped && !document.hidden) timer = setTimeout(loop, everyMs)
    }
    const onShow = () => { if (!document.hidden) loop() }
    document.addEventListener('visibilitychange', onShow)
    loop()
    return () => { stopped = true; clearTimeout(timer); document.removeEventListener('visibilitychange', onShow) }
  }, [code, everyMs, refresh])

  return { party, error, refresh, apply }
}

export const clock = (s: number | null) => {
  if (!s) return ''
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}
