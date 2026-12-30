import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import type { Db, Row } from '../supabase/functions/karaoke/db.ts'

/** Postgres embebido para probar sin cuenta de Supabase ni Docker. */
export async function localDb(dir?: string): Promise<Db> {
  const lite = new PGlite(dir)
  const [{ exists }] = (await lite.query<{ exists: boolean }>(
    `select exists (select 1 from information_schema.schemata where schema_name = 'karaoke') as exists`)).rows
  if (!exists) {
    const folder = path.join(import.meta.dirname, '../supabase/migrations')
    for (const file of (await readdir(folder)).filter((f) => f.endsWith('.sql')).sort()) {
      const sql = await readFile(path.join(folder, file), 'utf8')
      await lite.transaction(async (t) => { await t.exec(sql) })
    }
  }
  return {
    query: async (sql, params) => (await lite.query<Row>(sql, params as any[])).rows,
    tx: (fn) => lite.transaction((t) =>
      fn(async (sql, params) => (await t.query<Row>(sql, params as any[])).rows)) as any,
  }
}
