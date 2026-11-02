export type SqlValue = string | number | null
export type Row = Record<string, SqlValue>

export interface Statement {
  sql: string
  params?: SqlValue[]
}

/** The SQL the store needs. Rust serves it in the app, node:sqlite in tests. */
export interface Db {
  select(sql: string, params?: SqlValue[]): Promise<Row[]>
  /** Runs all statements in one transaction. */
  batch(statements: Statement[]): Promise<void>
}
