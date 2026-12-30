import process from 'node:process'
import type { Db } from './db.ts'
import { UserError } from './errors.ts'
import type { Video } from './types.ts'

const API = () => process.env.YOUTUBE_API_URL || 'https://www.googleapis.com/youtube/v3'
const ID = /^[\w-]{11}$/

export const isVideoId = (v: unknown): v is string => typeof v === 'string' && ID.test(v)

/** Saca el id de un enlace de YouTube; null si el texto no es un enlace. */
export function videoIdFromUrl(text: string): string | null {
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    return null
  }
  const host = url.hostname.replace(/^(www|m|music)\./, '')
  let id: string | null = null
  if (host === 'youtu.be') id = url.pathname.slice(1).split('/')[0]
  else if (host === 'youtube.com') {
    id = url.searchParams.get('v') ?? url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1] ?? null
  }
  return isVideoId(id) ? id : null
}

/** "PT1H4M9S" → 3849 */
export function parseDuration(iso: string | undefined): number | null {
  const m = iso?.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/)
  if (!m) return null
  const [d, h, min, s] = m.slice(1).map((n) => Number(n ?? 0))
  return d * 86400 + h * 3600 + min * 60 + s || null
}

export function searchTerm(raw: string): string {
  const term = raw.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 100)
  return /karaoke/.test(term) ? term : `${term} karaoke`
}

async function call(path: string, params: Record<string, string>) {
  const key = process.env.YOUTUBE_API_KEY
  if (!key) {
    throw new UserError(503, 'La búsqueda aún no está configurada. Mientras tanto, pega aquí un enlace de YouTube.')
  }
  const url = `${API()}/${path}?${new URLSearchParams(params)}`
  const res = await fetch(url, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(8000) })
    .catch(() => { throw new UserError(502, 'YouTube no respondió. Intenta otra vez.') })
  const body: any = await res.json().catch(() => ({}))
  if (!res.ok) {
    const reason = body?.error?.errors?.[0]?.reason ?? ''
    console.error('YouTube API', path, res.status, reason, body?.error?.message)
    if (res.status === 429 || /quota|rateLimit/i.test(reason)) {
      throw new UserError(429, 'Se acabaron las búsquedas de hoy en YouTube. Puedes pegar un enlace de YouTube.')
    }
    throw new UserError(502, 'YouTube rechazó la búsqueda. Puedes pegar un enlace de YouTube.')
  }
  return body
}

async function saveVideos(db: Db, videos: Video[]) {
  for (const v of videos) {
    await db.query(
      `insert into karaoke.videos (id, title, channel, seconds) values ($1, $2, $3, $4)
       on conflict (id) do update set title = excluded.title, channel = excluded.channel,
         seconds = coalesce(excluded.seconds, karaoke.videos.seconds), fetched_at = now()`,
      [v.id, v.title, v.channel, v.seconds],
    )
  }
}

export async function search(db: Db, raw: string): Promise<Video[]> {
  const linked = videoIdFromUrl(raw.trim())
  if (linked) return [await getVideo(db, linked)]
  if (raw.trim().length < 2) throw new UserError(400, 'Escribe el nombre de una canción o artista.')

  const term = searchTerm(raw)
  const [hit] = await db.query(
    `select video_ids from karaoke.searches where term = $1 and created_at > now() - interval '7 days'`, [term])
  if (hit) {
    const ids = hit.video_ids as string[]
    const rows = await db.query(`select id, title, channel, seconds from karaoke.videos where id = any($1)`, [ids])
    return ids.flatMap((id) => rows.find((r) => r.id === id) ?? []) as Video[]
  }

  const found = await call('search', {
    part: 'id', type: 'video', maxResults: '12', q: term, videoEmbeddable: 'true', videoSyndicated: 'true',
  })
  const ids: string[] = (found.items ?? []).map((i: any) => i?.id?.videoId).filter(isVideoId)
  let videos: Video[] = []
  if (ids.length) {
    const details = await call('videos', { part: 'snippet,contentDetails,status', id: ids.join(',') })
    const byId = new Map<string, Video>()
    for (const i of details.items ?? []) {
      if (i.status?.embeddable === false) continue
      byId.set(i.id, {
        id: i.id, title: i.snippet.title, channel: i.snippet.channelTitle,
        seconds: parseDuration(i.contentDetails?.duration),
      })
    }
    videos = ids.flatMap((id) => byId.get(id) ?? [])
  }
  await saveVideos(db, videos)
  // Los datos de YouTube no se guardan más de lo necesario.
  await db.query(`delete from karaoke.searches where created_at < now() - interval '7 days'`)
  await db.query(
    `insert into karaoke.searches (term, video_ids) values ($1, $2::jsonb)
     on conflict (term) do update set video_ids = excluded.video_ids, created_at = now()`,
    [term, JSON.stringify(videos.map((v) => v.id))],
  )
  return videos
}

/** Datos del video tomados del servidor, nunca de lo que mande el navegador. */
export async function getVideo(db: Db, id: string): Promise<Video> {
  const [known] = await db.query(
    `select id, title, channel, seconds from karaoke.videos where id = $1 and fetched_at > now() - interval '7 days'`, [id])
  if (known) return known as Video
  // oEmbed no usa clave ni gasta búsquedas.
  const watch = encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)
  const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${watch}`, { signal: AbortSignal.timeout(8000) })
    .catch(() => { throw new UserError(502, 'YouTube no respondió. Intenta otra vez.') })
  if (res.status === 401 || res.status === 403) {
    throw new UserError(422, 'Ese video no permite reproducirse fuera de YouTube. Prueba con otra versión.')
  }
  if (!res.ok) throw new UserError(404, 'No encontré ese video. Revisa el enlace.')
  const info: any = await res.json()
  const video: Video = { id, title: String(info.title), channel: String(info.author_name ?? ''), seconds: null }
  await saveVideos(db, [video])
  return video
}
