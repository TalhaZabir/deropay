"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PglitePoolAdapter = void 0;
const pglite_1 = require("@electric-sql/pglite");
class PglitePoolAdapter {
    pg = new pglite_1.PGlite();
    txChain = Promise.resolve();
    async runQuery(text, params = []) {
        if ((!params || params.length === 0) && text.trim().includes(';')) {
            const results = await this.pg.exec(text);
            const last = results[results.length - 1];
            return {
                rows: (last?.rows ?? []),
                rowCount: last?.affectedRows ?? last?.rows?.length ?? 0,
                command: 'EXEC',
                oid: 0,
                fields: [],
            };
        }
        const res = await this.pg.query(text, params);
        return {
            rows: res.rows,
            rowCount: res.affectedRows ?? res.rows.length,
            command: 'QUERY',
            oid: 0,
            fields: [],
        };
    }
    async query(text, params = []) {
        return this.runQuery(text, params);
    }
    async connect() {
        let releaseLock;
        const prev = this.txChain;
        this.txChain = new Promise((resolve) => {
            releaseLock = resolve;
        });
        await prev;
        return {
            query: (text, params = []) => this.runQuery(text, params),
            release: () => releaseLock(),
        };
    }
    async end() {
        await this.pg.close();
    }
}
exports.PglitePoolAdapter = PglitePoolAdapter;
