import type { Db } from './db.ts'
import { UserError } from './errors.ts'
import type { Video } from './types.ts'

const ID = /^[\w-]{11}$/

/** Saca el id del video de un enlace, aunque venga con texto alrededor (como al compartir). */
export function videoIdFromText(text: unknown): string | null {
  if (typeof text !== 'string') return null
  for (const word of text.slice(0, 1000).split(/\s+/).filter(Boolean)) {
    let url: URL
    try {
      url = new URL(/^https?:\/\//i.test(word) ? word : `https://${word}`)
    } catch {
      continue
    }
    const host = url.hostname.replace(/^(www|m|music)\./, '')
    let id: string | null | undefined
    if (host === 'youtu.be') id = url.pathname.slice(1).split('/')[0]
    else if (host === 'youtube.com') {
      id = url.searchParams.get('v') ?? url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1]
    }
    if (id && ID.test(id)) return id
  }
  return null
}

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
  await db.query(
    `insert into karaoke.videos (id, title, channel) values ($1, $2, $3)
     on conflict (id) do update set title = excluded.title, channel = excluded.channel, fetched_at = now()`,
    [video.id, video.title, video.channel])
  return video
}
