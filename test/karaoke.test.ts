import assert from 'node:assert/strict'
import { afterEach, before, beforeEach, test } from 'node:test'
import { localDb } from '../scripts/local-db.ts'
import type { Db } from '../supabase/functions/karaoke/db.ts'
import { handle } from '../supabase/functions/karaoke/handler.ts'
import { addSong, advance, checkHostPin, createParty, getState, moveSong, removeSong, setStatus } from '../supabase/functions/karaoke/queue.ts'
import { videoIdFromText } from '../supabase/functions/karaoke/link.ts'
import { getVideo, parseDuration, search, searchTerm } from '../supabase/functions/karaoke/youtube.ts'

const ANA = 'ana-token-ana-token', BETO = 'beto-token-beto-token'
const vid = (n: number) => ({ id: `video${String(n).padStart(6, '0')}`, title: `Canción ${n}`, channel: 'Canal' })
const rejects = (p: Promise<unknown>, status: number) => assert.rejects(p, (e: any) => e.status === status)

let db: Db, code: string, host: string
const realFetch = globalThis.fetch
before(async () => { db = await localDb() })
beforeEach(async () => { ({ code, hostToken: host } = await createParty(db, 'Cumple')) })
afterEach(() => { globalThis.fetch = realFetch; delete process.env.YOUTUBE_API_KEY; delete process.env.HOST_PIN })

test('la fila respeta el orden en que se eligió', async () => {
  await addSong(db, code, ANA, ' Ana ', vid(1))
  const second = await addSong(db, code, BETO, 'Beto', vid(2))
  assert.equal(second.position, 2)
  await addSong(db, code, ANA, 'Ana', vid(3))
  const s = await getState(db, code.toLowerCase(), ANA, '')
  assert.deepEqual(s.queue.map((q) => [q.singer, q.title, q.mine]),
    [['Ana', 'Canción 1', true], ['Beto', 'Canción 2', false], ['Ana', 'Canción 3', true]])
  assert.equal(s.isHost, false)
  assert.ok(!JSON.stringify(s).includes('hash'))
})

test('avanzar dos veces desde la misma canción no salta un turno', async () => {
  for (const n of [1, 2, 3]) await addSong(db, code, ANA, 'Ana', vid(n))
  await advance(db, code, host, null, false)
  const first = (await getState(db, code, '', host)).current!
  await Promise.all([advance(db, code, host, first.id, false), advance(db, code, host, first.id, false)])
  const s = await getState(db, code, '', host)
  assert.equal(s.current!.title, 'Canción 2')
  assert.equal(s.queue.length, 1)
})

test('al terminar la última queda en espera y retoma con la siguiente', async () => {
  await addSong(db, code, ANA, 'Ana', vid(1))
  await advance(db, code, host, null, false)
  await advance(db, code, host, (await getState(db, code, '', '')).current!.id, false)
  assert.equal((await getState(db, code, '', '')).current, null)
  await addSong(db, code, BETO, 'Beto', vid(2))
  await advance(db, code, host, null, false)
  assert.equal((await getState(db, code, '', '')).current!.singer, 'Beto')
})

test('permisos: solo el dueño o quien organiza quita, solo quien organiza avanza', async () => {
  const { id } = await addSong(db, code, ANA, 'Ana', vid(1))
  await rejects(removeSong(db, code, id, BETO, 'falso'), 409)
  await rejects(advance(db, code, 'falso', null, true), 403)
  const other = await createParty(db, 'Otra')
  await rejects(removeSong(db, other.code, id, BETO, other.hostToken), 409)
  await removeSong(db, code, id, ANA, '')
  const b = await addSong(db, code, BETO, 'Beto', vid(2))
  await removeSong(db, code, b.id, ANA, host)
  assert.equal((await getState(db, code, '', '')).queue.length, 0)
})

test('validaciones: nombre, repetidas, límite y código', async () => {
  await rejects(addSong(db, code, ANA, '   ', vid(1)), 400)
  await addSong(db, code, ANA, 'Ana', vid(1))
  await rejects(addSong(db, code, ANA, 'Ana', vid(1)), 409)
  for (let n = 2; n <= 10; n++) await addSong(db, code, ANA, 'Ana', vid(n))
  await rejects(addSong(db, code, ANA, 'Ana', vid(11)), 409)
  await rejects(getState(db, 'ZZZZZ', '', ''), 404)
  await db.query(`update karaoke.parties set expires_at = now() - interval '1 minute' where code = $1`, [code])
  await rejects(getState(db, code, '', ''), 404)
})

test('PIN de organizador', () => {
  assert.throws(() => checkHostPin('x'), (e: any) => e.status === 503)
  process.env.HOST_PIN = 'mi-pin-123'
  assert.throws(() => checkHostPin('otro'))
  assert.throws(() => checkHostPin(undefined))
  checkHostPin(' mi-pin-123 ')
})

test('reconoce enlaces de YouTube y nada más', () => {
  const id = 'dQw4w9WgXcQ'
  for (const u of [`https://www.youtube.com/watch?v=${id}&t=3`, `youtu.be/${id}?si=x`, `https://m.youtube.com/shorts/${id}`,
    `https://music.youtube.com/watch?v=${id}`, `Mira este karaoke\nhttps://youtu.be/${id}`]) {
    assert.equal(videoIdFromText(u), id)
  }
  for (const u of [`https://malo.com/watch?v=${id}`, 'bohemian rhapsody', 'https://youtube.com/playlist?list=PL1', '', null, 5]) {
    assert.equal(videoIdFromText(u), null)
  }
})

test('datos del video: guarda, reutiliza y explica los errores', async () => {
  let calls = 0
  globalThis.fetch = (async () => { calls++; return Response.json({ title: 'T & 1', author_name: 'C' }) }) as any
  assert.equal((await getVideo(db, 'aaaaaaaaaaa')).title, 'T & 1')
  await getVideo(db, 'aaaaaaaaaaa')
  assert.equal(calls, 1)
  globalThis.fetch = (async () => new Response('', { status: 401 })) as any
  await rejects(getVideo(db, 'bbbbbbbbbbb'), 422)
  globalThis.fetch = (async () => new Response('', { status: 404 })) as any
  await rejects(getVideo(db, 'ccccccccccc'), 404)
})

test('la búsqueda conserva el orden, filtra y reutiliza resultados', async () => {
  assert.equal(parseDuration('PT1H4M9S'), 3849)
  assert.equal(parseDuration('P0D'), null)
  assert.equal(searchTerm('  Luis   Miguel '), 'luis miguel karaoke')
  assert.equal(searchTerm('Karaoke Selena'), 'karaoke selena')
  process.env.YOUTUBE_API_KEY = 'prueba'
  let calls = 0
  globalThis.fetch = (async (url: string) => {
    calls++
    assert.ok(!url.includes('prueba'), 'la clave no viaja en la URL')
    return Response.json({ items: url.includes('/search?')
      ? [1, 2, 3].map((n) => ({ id: { videoId: vid(n).id } }))
      : [3, 2, 1].map((n) => ({ id: vid(n).id, snippet: { title: `T & ${n}`, channelTitle: 'C' },
          contentDetails: { duration: 'PT3M' }, status: { embeddable: n !== 2 } })) })
  }) as any
  const a = await search(db, 'Selena')
  assert.deepEqual(a.map((v) => [v.title, v.seconds]), [['T & 1', 180], ['T & 3', 180]])
  assert.deepEqual(await search(db, ' SELENA '), a)
  assert.equal((await getVideo(db, vid(1).id)).title, 'T & 1')
  assert.equal(calls, 2)
})

test('cuota agotada y clave faltante invitan a pegar el enlace', async () => {
  await rejects(search(db, 'algo sin clave'), 503)
  process.env.YOUTUBE_API_KEY = 'prueba'
  globalThis.fetch = (async () => Response.json(
    { error: { errors: [{ reason: 'quotaExceeded' }] } }, { status: 403 })) as any
  await rejects(search(db, 'algo nuevo'), 429)
})

test('la API responde rutas, permisos y CORS', async () => {
  process.env.HOST_PIN = 'mi-pin-123'
  const call = (method: string, path: string, body?: unknown, headers = {}) => handle(new Request(
    `https://x.supabase.co/karaoke${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined }), async () => db)
  assert.equal((await call('POST', '/fiestas', { name: 'A', pin: 'mal' })).status, 403)
  const made = await (await call('POST', '/fiestas', { name: 'A', pin: 'mi-pin-123' })).json()
  const base = `/fiestas/${made.code}`
  await db.query(`insert into karaoke.videos (id, title, channel) values ('abcdefghijk', 'Tema', 'C') on conflict do nothing`)
  const g = { 'x-guest': ANA }, h = { 'x-host': made.hostToken }
  const { id } = await (await call('POST', `${base}/canciones`, { singer: 'Ana', link: 'https://youtu.be/abcdefghijk' }, g)).json()
  assert.equal((await call('POST', `${base}/siguiente`, { from: null }, g)).status, 403)
  assert.equal((await call('DELETE', `${base}/canciones/${id}`, undefined, { 'x-guest': BETO })).status, 409)
  const s = await (await call('POST', `${base}/siguiente`, { from: null }, h)).json()
  assert.equal(s.current.title, 'Tema')
  assert.equal((await call('GET', '/otra')).status, 404)
  const pre = await call('OPTIONS', base)
  assert.equal(pre.status, 204)
  assert.match(pre.headers.get('access-control-allow-headers')!, /x-guest/)
})

test('login: con LOGIN_REQUIRED solo crea fiestas quien confirmó su correo', async (t) => {
  t.after(() => { delete process.env.LOGIN_REQUIRED; delete process.env.SUPABASE_URL })
  const users: Record<string, unknown> = {
    bueno: { email: 'a@ejemplo.com', email_confirmed_at: '2026-01-01' },
    'sin-confirmar': { email: 'b@ejemplo.com' }, anonimo: { is_anonymous: true },
  }
  let down = false
  globalThis.fetch = (async (url: string, init: any) => {
    assert.equal(url, 'https://x.supabase.co/auth/v1/user')
    if (down) return new Response('', { status: 503 })
    const user = users[init.headers.authorization.slice(7)]
    return Response.json(user ?? {}, { status: user ? 200 : 403 })
  }) as typeof fetch
  await db.query(`insert into karaoke.videos (id, title, channel) values ('abcdefghijk', 'Tema', 'C') on conflict do nothing`)
  process.env.SUPABASE_URL = 'https://x.supabase.co'
  process.env.HOST_PIN = 'mi-pin-123'
  const req = (method: string, path: string, token = '', body?: unknown) => handle(new Request(`https://x.supabase.co/karaoke/fiestas${path}`,
    { method, headers: { 'x-guest': ANA, ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined }), async () => db)

  assert.deepEqual(await (await req('GET', '')).json(), { loginRequired: false })
  process.env.LOGIN_REQUIRED = '1'
  assert.deepEqual(await (await req('GET', '')).json(), { loginRequired: true })
  // El PIN ya no alcanza: hace falta una cuenta confirmada.
  for (const token of ['', 'falso', 'sin-confirmar', 'anonimo'])
    assert.equal((await req('POST', '', token, { name: 'A', pin: 'mi-pin-123' })).status, 401, token)
  down = true
  assert.equal((await req('POST', '', 'bueno', { name: 'A' })).status, 502)
  down = false
  const made = await (await req('POST', '', 'bueno', { name: 'A', code: 'fiesta ana' })).json()
  assert.equal(made.code, 'FIESTAANA')
  // Los invitados entran y agregan solo con el código, sin cuenta.
  assert.equal((await req('GET', '/fiestaana')).status, 200)
  assert.equal((await req('POST', '/fiestaana/canciones', '', { singer: 'Ana', link: 'https://youtu.be/abcdefghijk' })).status, 200)
})

test('código elegido: formato, repetido y reutilizable al vencer', async () => {
  assert.equal((await createParty(db, 'A', ' Peña-26 ')).code, 'PENA26')
  await rejects(createParty(db, 'B', 'pena26'), 409)
  for (const bad of ['abc', 'a'.repeat(13), 'hola/../x', 'hola!']) await rejects(createParty(db, 'B', bad), 400)
  await db.query(`update karaoke.parties set expires_at = now() where code = 'PENA26'`)
  const [old] = await db.query(`select id from karaoke.parties where code = 'PENA26'`)
  await db.query(`insert into karaoke.songs (party_id, singer, guest_hash, video_id, title, channel) values ($1, 'A', 'h', 'v', 't', 'c')`, [old.id])
  assert.equal((await createParty(db, 'C', 'pena26')).code, 'PENA26')
  assert.equal((await getState(db, 'PENA26', '', '')).queue.length, 0)
  assert.equal((await db.query(`select 1 from karaoke.songs where party_id = $1`, [old.id])).length, 1, 'la fiesta vencida conserva sus canciones')
  assert.match((await createParty(db, 'D', '')).code, /^[A-Z0-9]{5}$/)
})

const titles = async () => (await getState(db, code, '', host)).queue.map((q) => q.title.slice(-1)).join('')

test('orden: quien organiza mueve, y lo nuevo sigue llegando al final', async () => {
  const ids: number[] = []
  for (const n of [1, 2, 3, 4]) ids.push((await addSong(db, code, ANA, 'Ana', vid(n))).id)
  await moveSong(db, code, host, ids[3], ids[0])
  assert.equal(await titles(), '4123')
  await moveSong(db, code, host, ids[0], null)
  assert.equal(await titles(), '4231')
  await addSong(db, code, BETO, 'Beto', vid(5))
  assert.equal(await titles(), '42315')
  await rejects(moveSong(db, code, 'falso', ids[0], null), 403)
  await rejects(moveSong(db, code, host, ids[0], 999999), 409)
  const other = await createParty(db, 'Otra')
  await rejects(moveSong(db, other.code, other.hostToken, ids[0], null), 409)
  await advance(db, code, host, null, false)
  assert.equal((await getState(db, code, '', '')).current!.title, 'Canción 4')
})

test('estados: lo cantado se conserva y se puede corregir', async () => {
  const ids: number[] = []
  for (const n of [1, 2, 3]) ids.push((await addSong(db, code, ANA, 'Ana', vid(n))).id)
  await advance(db, code, host, null, false)
  await rejects(setStatus(db, code, host, ids[0], 'done'), 409)
  await advance(db, code, host, ids[0], false)
  await advance(db, code, host, ids[1], true)
  const past = async (h: string) => (await getState(db, code, '', h)).history.map((s) => [s.title.slice(-1), s.status].join())
  assert.deepEqual(await past(''), ['2,skipped', '1,done'])
  await setStatus(db, code, host, ids[1], 'done')
  assert.deepEqual(await past(''), ['2,done', '1,done'])
  await addSong(db, code, BETO, 'Beto', vid(4))
  await setStatus(db, code, host, ids[0], 'queued')
  assert.equal(await titles(), '41')
  await addSong(db, code, BETO, 'Beto', vid(5))
  assert.equal(await titles(), '415')
  await setStatus(db, code, host, ids[0], 'removed')
  assert.deepEqual(await past(''), ['2,done'])
  assert.deepEqual(await past(host), ['1,removed', '2,done'])
  await rejects(setStatus(db, code, 'falso', ids[0], 'queued'), 403)
  const other = await createParty(db, 'Otra')
  await rejects(setStatus(db, other.code, other.hostToken, ids[0], 'queued'), 404)
  const [{ n }] = await db.query(`select count(*)::int as n from karaoke.songs s join karaoke.parties p on p.id = s.party_id where p.code = $1`, [code])
  assert.equal(n, 5)
})
