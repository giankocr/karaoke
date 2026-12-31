// La misma API que corre en Supabase, en http://localhost:4000 y con una base local.
import { createServer } from 'node:http'
import path from 'node:path'
import { handle } from '../supabase/functions/karaoke/handler.ts'
import { fakeAuth } from './local-auth.ts'
import { localDb } from './local-db.ts'

try { process.loadEnvFile(path.join(import.meta.dirname, '../.env.local')) } catch { /* es opcional */ }
process.env.HOST_PIN ||= 'local'
process.env.LOGIN_REQUIRED ??= '1'
process.env.SUPABASE_URL = 'http://localhost:4000'
const db = localDb(path.join(import.meta.dirname, '../.data'))

createServer(async (req, res) => {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c)
  const request = new Request(`http://localhost:4000${req.url}`, {
    method: req.method, headers: req.headers as Record<string, string>,
    body: chunks.length ? Buffer.concat(chunks) : undefined,
  })
  const out = req.url!.startsWith('/auth/') ? await fakeAuth(request) : await handle(request, () => db)
  res.writeHead(out.status, Object.fromEntries(out.headers))
  res.end(Buffer.from(await out.arrayBuffer()))
}).listen(4000, '127.0.0.1', () => console.log(`API local en http://localhost:4000 (PIN: ${process.env.HOST_PIN})`))
