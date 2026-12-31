import { checkLogin, loginRequired } from './auth.ts'
import type { Db } from './db.ts'
import { UserError } from './errors.ts'
import { addSong, advance, checkHostPin, createParty, findParty, getState, moveSong, removeSong, setStatus } from './queue.ts'
import type { Status } from './types.ts'
import { videoIdFromText } from './link.ts'
import { getVideo, search } from './youtube.ts'

// Sin cookies: los permisos viajan en x-guest y x-host, así que "*" es seguro.
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, x-guest, x-host',
  'access-control-max-age': '86400',
}

async function route(req: Request, open: () => Promise<Db>): Promise<unknown> {
  const url = new URL(req.url)
  const [root, code, action, id, extra] = url.pathname.split('/').filter(Boolean).slice(1)
  const guest = (req.headers.get('x-guest') ?? '').slice(0, 100)
  const host = (req.headers.get('x-host') ?? '').slice(0, 100)
  const body = async () => {
    const data = await req.json().catch(() => null)
    if (!data || typeof data !== 'object') throw new UserError(400, 'Solicitud inválida.')
    return data as Record<string, unknown>
  }
  const missing = new UserError(404, 'Esa dirección no existe.')
  if (root !== 'fiestas' || extra) throw missing

  switch (`${req.method} ${action ?? (code ? 'fiesta' : '')}${id ? '/id' : ''}`) {
    case 'GET ':
      return { loginRequired: loginRequired() }
    case 'POST ': {
      const { name, pin, code: chosen } = await body()
      // Con el login activo, la cuenta reemplaza al PIN. Los invitados nunca necesitan cuenta.
      if (loginRequired()) await checkLogin(req)
      else checkHostPin(pin)
      return createParty(await open(), name, chosen)
    }
    case 'GET fiesta':
      return getState(await open(), code, guest, host)
    case 'GET buscar': {
      const db = await open()
      // Solo quien está en una fiesta activa puede gastar búsquedas de YouTube.
      await findParty(db, code)
      return { videos: await search(db, url.searchParams.get('q') ?? '') }
    }
    case 'POST canciones': {
      const { singer, link } = await body()
      const videoId = videoIdFromText(link)
      if (!videoId) throw new UserError(400, 'Eso no parece un enlace de un video de YouTube. Cópialo desde “Compartir”.')
      const db = await open()
      await findParty(db, code)
      return addSong(db, code, guest, singer, await getVideo(db, videoId))
    }
    case 'DELETE canciones/id':
      if (!/^\d{1,9}$/.test(id)) throw new UserError(400, 'Canción inválida.')
      return removeSong(await open(), code, Number(id), guest, host)
    case 'POST canciones/id': {
      if (!/^\d{1,9}$/.test(id)) throw new UserError(400, 'Canción inválida.')
      const { status, before } = await body()
      const db = await open()
      if (status !== undefined) {
        if (!['queued', 'done', 'skipped', 'removed'].includes(status as string)) throw new UserError(400, 'Estado inválido.')
        await setStatus(db, code, host, Number(id), status as Status)
      } else {
        if (before !== null && !Number.isInteger(before)) throw new UserError(400, 'Canción inválida.')
        await moveSong(db, code, host, Number(id), before as number | null)
      }
      return getState(db, code, guest, host)
    }
    case 'POST siguiente': {
      const { from, skipped } = await body()
      if (from !== null && !Number.isInteger(from)) throw new UserError(400, 'Canción inválida.')
      const db = await open()
      await advance(db, code, host, from as number | null, skipped === true)
      return getState(db, code, guest, host)
    }
  }
  throw missing
}

export async function handle(req: Request, open: () => Promise<Db>): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  const headers = { ...CORS, 'cache-control': 'private, no-store' }
  try {
    return Response.json((await route(req, open)) ?? { ok: true }, { headers })
  } catch (e) {
    if (e instanceof UserError) return Response.json({ error: e.message }, { status: e.status, headers })
    console.error(e)
    return Response.json({ error: 'Algo falló de nuestro lado. Intenta otra vez.' }, { status: 500, headers })
  }
}
