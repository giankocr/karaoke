import process from 'node:process'
import type { Db } from './db.ts'
import { UserError } from './errors.ts'
import { ID } from './link.ts'
import type { Found, Video } from './types.ts'

/** Título y canal, tomados de YouTube (oEmbed: público, sin clave ni cuota), nunca del navegador. */
export async function getVideo(db: Db, id: string): Promise<Video> {
  const [known] = await db.query(
    `select id, title, channel from karaoke.videos where id = $1 and fetched_at > now() - interval '7 days'`, [id])
  if (known) return known as Video
  const watch = encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)
  const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${watch}`, { signal: AbortSignal.timeout(8000) })
    .catch(() => { throw new UserError(502, 'YouTube no respondió. Intenta otra vez.') })
  if (res.status === 401 || res.status === 403) {
    throw new UserError(422, 'Ese video no permite reproducirse fuera de YouTube. Prueba con otra versión.')
  }
  if (!res.ok) throw new UserError(404, 'No encontré ese video. Revisa el enlace.')
  const info: any = await res.json()
  const video: Video = { id, title: String(info.title), channel: String(info.author_name ?? '') }
  await saveVideo(db, video)
  return video
}

const saveVideo = (db: Db, v: Video) => db.query(
  `insert into karaoke.videos (id, title, channel) values ($1, $2, $3)
   on conflict (id) do update set title = excluded.title, channel = excluded.channel, fetched_at = now()`,
  [v.id, v.title, v.channel])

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
  if (!key) throw new UserError(503, 'La búsqueda por nombre aún no está activa. Pega el enlace de YouTube de tu canción.')
  const api = process.env.YOUTUBE_API_URL || 'https://www.googleapis.com/youtube/v3'
  const res = await fetch(`${api}/${path}?${new URLSearchParams(params)}`, {
    headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(8000),
  }).catch(() => { throw new UserError(502, 'YouTube no respondió. Intenta otra vez.') })
  const body: any = await res.json().catch(() => ({}))
  if (!res.ok) {
    const reason = body?.error?.errors?.[0]?.reason ?? ''
    console.error('YouTube API', path, res.status, reason, body?.error?.message)
    if (res.status === 429 || /quota|rateLimit/i.test(reason)) {
      throw new UserError(429, 'Se acabaron las búsquedas de hoy. Pega el enlace de YouTube de tu canción.')
    }
    throw new UserError(502, 'YouTube rechazó la búsqueda. Pega el enlace de YouTube de tu canción.')
  }
  return body
}

export async function search(db: Db, raw: string): Promise<Found[]> {
  if (raw.trim().length < 2) throw new UserError(400, 'Escribe el nombre de una canción o artista.')
  const term = searchTerm(raw)
  const [hit] = await db.query(
    `select videos from karaoke.searches where term = $1 and created_at > now() - interval '7 days'`, [term])
  if (hit) return hit.videos as Found[]

  const found = await call('search', {
    part: 'id', type: 'video', maxResults: '12', q: term, videoEmbeddable: 'true', videoSyndicated: 'true',
  })
  const ids: string[] = (found.items ?? []).map((i: any) => i?.id?.videoId).filter((id: unknown) => typeof id === 'string' && ID.test(id))
  const videos: Found[] = []
  if (ids.length) {
    // Trae la duración y los títulos completos; no cuenta contra las 100 búsquedas diarias.
    const details = await call('videos', { part: 'snippet,contentDetails,status', id: ids.join(',') })
    for (const id of ids) {
      const v = (details.items ?? []).find((i: any) => i.id === id)
      if (!v || v.status?.embeddable === false) continue
      videos.push({ id, title: v.snippet.title, channel: v.snippet.channelTitle, seconds: parseDuration(v.contentDetails?.duration) })
    }
  }
  for (const v of videos) await saveVideo(db, v)
  await db.query(`delete from karaoke.searches where created_at < now() - interval '7 days'`)
  await db.query(
    `insert into karaoke.searches (term, videos) values ($1, $2::jsonb)
     on conflict (term) do update set videos = excluded.videos, created_at = now()`,
    [term, JSON.stringify(videos)])
  return videos
}
