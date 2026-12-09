import pg from 'pg';

export type Row = Record<string, unknown>;

export interface Queryable {
  query<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  one<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T | null>;
}

class ClientQueryable implements Queryable {
  constructor(private readonly client: pg.PoolClient | pg.Pool) {}

  async query<T extends Row = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
    const res = await this.client.query(sql, params);
    return res.rows as T[];
  }

  async one<T extends Row = Row>(sql: string, params: unknown[] = []): Promise<T | null> {
    const rows = await this.query<T>(sql, params);
    return rows[0] ?? null;
  }
}

/**
 * Thin wrapper over a pg pool. SQL stays explicit on purpose: the interesting
 * parts of this system (row locks, SKIP LOCKED outbox relay, idempotent payment
 * capture) read best as plain SQL.
 */
export class Db implements Queryable {
  private readonly pool: pg.Pool;
  private readonly root: ClientQueryable;

  constructor(url: string) {
    this.pool = new pg.Pool({ connectionString: url, max: 20 });
    this.root = new ClientQueryable(this.pool);
  }

  query<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T[]> {
    return this.root.query<T>(sql, params);
  }

  one<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T | null> {
    return this.root.one<T>(sql, params);
  }

  /** Run fn inside a transaction; rolls back on throw. */
  async tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      const result = await fn(new ClientQueryable(client));
      await client.query('commit');
      return result;
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export const DB = Symbol('DB');
