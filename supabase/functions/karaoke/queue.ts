import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { Buffer } from 'node:buffer'
import process from 'node:process'
import type { Db, Query, Row } from './db.ts'
import { UserError } from './errors.ts'
import type { PartyState, Song, Status, Video } from './types.ts'

// Sin vocales ni caracteres que se confundan al dictarlos (0/O, 1/I/L).
const ALPHABET = 'BCDFGHJKMNPQRSTVWXYZ23456789'
const PARTY_HOURS = 48
const ORDER = 'coalesce(position, id)'
const MAX_PER_GUEST = 10
const MAX_PER_PARTY = 200

const hash = (token: string) => createHash('sha256').update(token).digest('hex')
const same = (a: string, b: string) => timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)))

function cleanText(value: unknown, max: number, missing: string): string {
  const text = typeof value === 'string' ? value.normalize('NFC').replace(/\s+/g, ' ').trim() : ''
  if (!text) throw new UserError(400, missing)
  return Array.from(text).slice(0, max).join('')
}

export function checkHostPin(pin: unknown) {
  const expected = process.env.HOST_PIN
  if (!expected) throw new UserError(503, 'Falta configurar HOST_PIN en Supabase para poder crear fiestas.')
  if (typeof pin !== 'string' || !same(pin.trim(), expected)) throw new UserError(403, 'Ese PIN no es correcto.')
}

/** Código elegido por quien organiza: "Cumple Ana" → "CUMPLEANA". Vacío si no eligió uno. */
function chosenCode(value: unknown): string {
  const text = typeof value === 'string' ? value.normalize('NFD').replace(/[\u0300-\u036f\s-]/g, '').toUpperCase() : ''
  if (text && !/^[A-Z0-9]{4,12}$/.test(text)) throw new UserError(400, 'El código debe tener entre 4 y 12 letras o números.')
  return text
}

export async function createParty(db: Db, name: unknown, wanted?: unknown) {
  const partyName = cleanText(name, 60, 'Ponle un nombre a la fiesta.')
  const chosen = chosenCode(wanted)
  // Un código de una fiesta vencida vuelve a quedar libre; esa fiesta y sus canciones se conservan.
  if (chosen) await db.query(`update karaoke.parties set code = code || '-' || id where code = $1 and expires_at <= now()`, [chosen])
  const hostToken = randomBytes(24).toString('base64url')
  for (let i = 0; i < 5; i++) {
    const code = chosen || Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
    const [row] = await db.query(
      `insert into karaoke.parties (code, name, host_hash, expires_at)
       values ($1, $2, $3, now() + make_interval(hours => $4)) on conflict (code) do nothing returning code`,
      [code, partyName, hash(hostToken), PARTY_HOURS])
    if (row) return { code, hostToken }
    if (chosen) throw new UserError(409, 'Ese código ya está en uso. Prueba con otro.')
  }
  throw new Error('No se pudo generar un código libre')
}

export async function findParty(db: Db, code: string): Promise<Row> {
  const [party] = await db.query(
    `select id, code, name, host_hash from karaoke.parties where code = $1 and expires_at > now()`,
    [code.toUpperCase()])
  if (!party) throw new UserError(404, 'No hay una fiesta activa con ese código.')
  return party
}

const isHost = (party: Row, token: string) => !!token && hash(token) === party.host_hash

export async function getState(db: Db, code: string, guest: string, host: string): Promise<PartyState> {
  const party = await findParty(db, code)
  const rows = await db.query(
    `select id, singer, guest_hash, video_id, title, channel, status from karaoke.songs
     where party_id = $1 and status in ('playing', 'queued') order by ${ORDER}`, [party.id])
  const admin = isHost(party, host)
  const past = await db.query(
    `select id, singer, guest_hash, video_id, title, channel, status from karaoke.songs
     where party_id = $1 and (status in ('done', 'skipped') or ($2 and status = 'removed'))
     order by coalesce(finished_at, created_at) desc, id desc limit 200`, [party.id, admin])
  const me = guest ? hash(guest) : null
  const song = (r: Row): Song => ({
    id: r.id, singer: r.singer, videoId: r.video_id, title: r.title, channel: r.channel, mine: r.guest_hash === me,
  })
  const playing = rows.find((r) => r.status === 'playing')
  return {
    code: party.code, name: party.name, isHost: admin,
    current: playing ? song(playing) : null,
    queue: rows.filter((r) => r.status === 'queued').map(song),
    history: past.map((r) => ({ ...song(r), status: r.status })),
  }
}

export async function addSong(db: Db, code: string, guest: string, singer: unknown, video: Video) {
  if (guest.length < 16) throw new UserError(400, 'Recarga la página e intenta otra vez.')
  const name = cleanText(singer, 40, 'Escribe tu nombre para saber quién canta.')
  const party = await findParty(db, code)
  return db.tx(async (q) => {
    // El bloqueo hace que el orden de la fila sea exactamente el orden en que se eligió.
    await q(`select id from karaoke.parties where id = $1 for update`, [party.id])
    const [n] = await q(
      `select count(*)::int as total, (count(*) filter (where guest_hash = $2))::int as mine,
              (count(*) filter (where guest_hash = $2 and video_id = $3))::int as repeated
       from karaoke.songs where party_id = $1 and status = 'queued'`, [party.id, hash(guest), video.id])
    if (n.repeated) throw new UserError(409, 'Ya tienes esa canción en la fila.')
    if (n.mine >= MAX_PER_GUEST) throw new UserError(409, `Ya tienes ${MAX_PER_GUEST} canciones en la fila. Canta una primero.`)
    if (n.total >= MAX_PER_PARTY) throw new UserError(409, 'La fila está llena por ahora.')
    const [row] = await q(
      `insert into karaoke.songs (party_id, singer, guest_hash, video_id, title, channel)
       values ($1, $2, $3, $4, $5, $6) returning id, title`,
      [party.id, name, hash(guest), video.id, video.title, video.channel])
    return { id: row.id as number, title: row.title as string, position: n.total + 1 }
  })
}

export async function removeSong(db: Db, code: string, id: number, guest: string, host: string) {
  const party = await findParty(db, code)
  const rows = await db.query(
    `update karaoke.songs set status = 'removed', finished_at = now()
     where id = $1 and party_id = $2 and status = 'queued' and ($3 or guest_hash = $4) returning id`,
    [id, party.id, isHost(party, host), hash(guest)])
  if (!rows.length) throw new UserError(409, 'Esa canción ya no está en la fila o no es tuya.')
}

/**
 * Termina la canción `from` (null = no suena nada) y arranca la siguiente.
 * Si otra pantalla ya avanzó, no hace nada: así nunca se salta un turno dos veces.
 */
export async function advance(db: Db, code: string, host: string, from: number | null, skipped: boolean) {
  const party = await findParty(db, code)
  if (!isHost(party, host)) throw new UserError(403, 'Solo quien organiza puede controlar la música.')
  await db.tx(async (q) => {
    await q(`select id from karaoke.parties where id = $1 for update`, [party.id])
    const [playing] = await q(`select id from karaoke.songs where party_id = $1 and status = 'playing'`, [party.id])
    if ((playing?.id ?? null) !== from) return
    if (playing) await q(`update karaoke.songs set status = $2, finished_at = now() where id = $1`, [playing.id, skipped ? 'skipped' : 'done'])
    await q(
      `update karaoke.songs set status = 'playing' where id =
         (select id from karaoke.songs where party_id = $1 and status = 'queued' order by ${ORDER} limit 1)`, [party.id])
  })
}

async function asHost<T>(db: Db, code: string, host: string, fn: (q: Query, partyId: number) => Promise<T>): Promise<T> {
  const party = await findParty(db, code)
  if (!isHost(party, host)) throw new UserError(403, 'Solo quien organiza puede cambiar la fila.')
  return db.tx(async (q) => {
    await q(`select id from karaoke.parties where id = $1 for update`, [party.id])
    return fn(q, party.id)
  })
}

const queued = (q: Query, partyId: number) =>
  q(`select id, ${ORDER} as place from karaoke.songs where party_id = $1 and status = 'queued' order by ${ORDER}`, [partyId])

/** Reparte los mismos lugares en el orden nuevo: así las canciones que lleguen después siguen quedando al final. */
async function place(q: Query, songs: Row[]) {
  const places = songs.map((s) => s.place as number).sort((a, b) => a - b)
  for (const [i, s] of songs.entries()) {
    if (s.place !== places[i]) await q(`update karaoke.songs set position = $2 where id = $1`, [s.id, places[i]])
  }
}

/** Pone la canción `id` justo antes de `before`, o al final si es null. */
export function moveSong(db: Db, code: string, host: string, id: number, before: number | null) {
  return asHost(db, code, host, async (q, partyId) => {
    const songs = await queued(q, partyId)
    const song = songs.find((s) => s.id === id)
    const rest = songs.filter((s) => s.id !== id)
    const at = before === null ? rest.length : rest.findIndex((s) => s.id === before)
    if (!song || at < 0) throw new UserError(409, 'La fila cambió. Intenta otra vez.')
    await place(q, [...rest.slice(0, at), song, ...rest.slice(at)])
  })
}

/** Cambia el estado a mano. Al volver a la fila, la canción queda de última. */
export function setStatus(db: Db, code: string, host: string, id: number, status: Status) {
  return asHost(db, code, host, async (q, partyId) => {
    const [song] = await q(`select id, status, ${ORDER} as place from karaoke.songs where id = $1 and party_id = $2`, [id, partyId])
    if (!song) throw new UserError(404, 'Esa canción no es de esta fiesta.')
    if (song.status === 'playing') throw new UserError(409, 'Esa canción está sonando. Termínala o sáltala primero.')
    if (song.status === status) return
    if (status === 'queued') await place(q, [...await queued(q, partyId), song])
    await q(
      `update karaoke.songs set status = $2, finished_at = case when $2 = 'queued' then null else coalesce(finished_at, now()) end
       where id = $1`, [id, status])
  })
}
