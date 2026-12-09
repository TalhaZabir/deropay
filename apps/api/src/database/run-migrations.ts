import * as fs from 'fs';
import * as path from 'path';
import { DatabaseService } from './database.service';

export async function runSqlMigrations(db: DatabaseService): Promise<string[]> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename VARCHAR(255) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const distMigrationsDir = path.join(__dirname, 'migrations');
  const migrationsDir = fs.existsSync(distMigrationsDir)
    ? distMigrationsDir
    : path.resolve(__dirname, '../../src/database/migrations');
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const applied: string[] = [];
  for (const file of files) {
    const exists = await db.query<{ filename: string }>(
      'SELECT filename FROM schema_migrations WHERE filename = $1',
      [file],
    );
    if (exists.rows.length > 0) {
      continue;
    }

    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    await db.withTransaction(async (client) => {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
    });
    applied.push(file);
  }
  return applied;
}

if (require.main === module) {
  const db = new DatabaseService();
  runSqlMigrations(db)
    .then((applied) => {
      console.log('Migrations applied:', applied.length ? applied.join(', ') : 'none (up to date)');
      return db.onModuleDestroy();
    })
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}
