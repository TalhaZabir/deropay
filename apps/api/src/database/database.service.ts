import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';

export interface DbClient {
  query<T extends QueryResultRow = any>(text: string, params?: any[]): Promise<QueryResult<T>>;
}

export interface PoolLike {
  query<T extends QueryResultRow = any>(text: string, params?: any[]): Promise<QueryResult<T>>;
  connect(): Promise<DbClient & { release?: () => void }>;
  end(): Promise<void>;
}

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly pool: PoolLike;

  constructor(customPool?: PoolLike) {
    if (customPool) {
      this.pool = customPool;
    } else {
      const connectionString =
        process.env.DATABASE_URL || 'postgresql://deropay:deropay_dev_secret@localhost:5432/deropay_db';
      this.pool = new Pool({
        connectionString,
        // Render's internal connection string needs no TLS; set DATABASE_SSL=true
        // when connecting through an external/public database URL.
        ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
        max: 20,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 5000,
      });
    }
  }

  async query<T extends QueryResultRow = any>(text: string, params: any[] = []): Promise<QueryResult<T>> {
    return this.pool.query<T>(text, params);
  }

  /**
   * Execute callback inside an ACID PostgreSQL transaction.
   * Automatically commits on success and rolls back on any error.
   */
  async withTransaction<T>(fn: (client: DbClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore rollback failure when connection is already closed
      }
      throw err;
    } finally {
      if (typeof client.release === 'function') {
        client.release();
      }
    }
  }

  async healthCheck(): Promise<boolean> {
    try {
      await this.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
