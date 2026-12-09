import { QueryResult, QueryResultRow } from 'pg';
import { DbClient, PoolLike } from '../src/database/database.service';
export declare class PglitePoolAdapter implements PoolLike {
    private readonly pg;
    private txChain;
    private runQuery;
    query<T extends QueryResultRow = any>(text: string, params?: any[]): Promise<QueryResult<T>>;
    connect(): Promise<DbClient & {
        release?: () => void;
    }>;
    end(): Promise<void>;
}
