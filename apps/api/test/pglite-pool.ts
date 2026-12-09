import { PGlite } from '@electric-sql/pglite';
import { QueryResult, QueryResultRow } from 'pg';
import { DbClient, PoolLike } from '../src/database/database.service';

export class PglitePoolAdapter implements PoolLike {
  private readonly pg = new PGlite();
  private txChain: Promise<void> = Promise.resolve();

  private async runQuery<T extends QueryResultRow = any>(
    text: string,
    params: any[] = [],
  ): Promise<QueryResult<T>> {
    if ((!params || params.length === 0) && text.trim().includes(';')) {
      const results = await this.pg.exec(text);
      const last = results[results.length - 1];
      return {
        rows: (last?.rows ?? []) as T[],
        rowCount: last?.affectedRows ?? last?.rows?.length ?? 0,
        command: 'EXEC',
        oid: 0,
        fields: [],
      };
    }

    const res = await this.pg.query<T>(text, params);
    return {
      rows: res.rows,
      rowCount: res.affectedRows ?? res.rows.length,
      command: 'QUERY',
      oid: 0,
      fields: [],
    };
  }

  async query<T extends QueryResultRow = any>(
    text: string,
    params: any[] = [],
  ): Promise<QueryResult<T>> {
    return this.runQuery<T>(text, params);
  }

  async connect(): Promise<DbClient & { release?: () => void }> {
    let releaseLock!: () => void;
    const prev = this.txChain;
    this.txChain = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    await prev;

    return {
      query: <T extends QueryResultRow = any>(text: string, params: any[] = []) =>
        this.runQuery<T>(text, params),
      release: () => releaseLock(),
    };
  }

  async end(): Promise<void> {
    await this.pg.close();
  }
}
