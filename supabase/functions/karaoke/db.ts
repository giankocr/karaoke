export type Row = Record<string, any>
export type Query = (sql: string, params?: unknown[]) => Promise<Row[]>
export type Db = { query: Query; tx: <T>(fn: (q: Query) => Promise<T>) => Promise<T> }
