import { Injectable } from '@nestjs/common';
import { CryptoService } from '../crypto/crypto.service';
import { DatabaseService, DbClient } from '../../database/database.service';

export interface AuditLogInput {
  actorUserId?: string | null;
  actorAdminId?: string | null;
  actorRole: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  beforeState?: Record<string, any> | null;
  afterState?: Record<string, any> | null;
  ipAddress?: string | null;
}

@Injectable()
export class AuditService {
  constructor(
    private readonly db: DatabaseService,
    private readonly crypto: CryptoService,
  ) {}

  async record(input: AuditLogInput, txClient?: DbClient): Promise<void> {
    const runner = txClient ?? this.db;
    const latest = await runner.query<{ entry_hash: string }>(
      'SELECT entry_hash FROM audit_logs ORDER BY created_at DESC LIMIT 1',
    );
    const prevHash = latest.rows[0]?.entry_hash ?? '0'.repeat(64);
    const canonical = JSON.stringify({
      prevHash,
      actorUserId: input.actorUserId ?? null,
      actorAdminId: input.actorAdminId ?? null,
      actorRole: input.actorRole,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      beforeState: input.beforeState ?? null,
      afterState: input.afterState ?? null,
    });
    const entryHash = this.crypto.sha256(canonical);

    await runner.query(
      `INSERT INTO audit_logs (
        actor_user_id, actor_admin_id, actor_role, action, entity_type, entity_id,
        before_state, after_state, ip_address, prev_hash, entry_hash
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        input.actorUserId ?? null,
        input.actorAdminId ?? null,
        input.actorRole,
        input.action,
        input.entityType,
        input.entityId ?? null,
        input.beforeState ? JSON.stringify(input.beforeState) : null,
        input.afterState ? JSON.stringify(input.afterState) : null,
        input.ipAddress ?? null,
        prevHash,
        entryHash,
      ],
    );
  }
}
