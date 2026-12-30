import pg from 'npm:pg@8.23.1'
import type { Db } from './db.ts'
import { handle } from './handler.ts'

const pool = new pg.Pool({ connectionString: Deno.env.get('SUPABASE_DB_URL'), max: 2, idleTimeoutMillis: 20000 })
pool.on('error', (e: Error) => console.error('Conexión inactiva cerrada:', e.message))

const db: Db = {
  query: async (sql, params) => (await pool.query(sql, params)).rows,
  async tx(fn) {
    const client = await pool.connect()
    let broken: Error | undefined
    try {
      await client.query('begin')
      const out = await fn(async (sql, params) => (await client.query(sql, params)).rows)
      await client.query('commit')
      return out
    } catch (e) {
      await client.query('rollback').catch((r: Error) => { broken = r })
      throw e
    } finally {
      client.release(broken)
    }
  },
}

Deno.serve((req: Request) => handle(req, () => Promise.resolve(db)))
