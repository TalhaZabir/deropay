import { Injectable } from '@nestjs/common';
import { Observable, Subject, filter, map } from 'rxjs';
import { DatabaseService, DbClient } from '../../database/database.service';

export interface NotificationPayload {
  userId: string;
  channel?: 'IN_APP' | 'PUSH' | 'SMS' | 'EMAIL';
  eventType: string;
  title: string;
  body: string;
  referenceId?: string | null;
}

@Injectable()
export class NotificationsService {
  private readonly stream$ = new Subject<{ userId: string; data: Record<string, any> }>();

  constructor(private readonly db: DatabaseService) {}

  async send(input: NotificationPayload, txClient?: DbClient): Promise<void> {
    const runner = txClient ?? this.db;
    const res = await runner.query<{ notification_id: string; created_at: Date }>(
      `INSERT INTO notification_logs (user_id, channel, event_type, title, body, reference_id, delivery_status)
       VALUES ($1, $2, $3, $4, $5, $6, 'SENT')
       RETURNING notification_id, created_at`,
      [
        input.userId,
        input.channel ?? 'IN_APP',
        input.eventType,
        input.title,
        input.body,
        input.referenceId ?? null,
      ],
    );

    const row = res.rows[0];
    if (row) {
      this.stream$.next({
        userId: input.userId,
        data: {
          notificationId: row.notification_id,
          eventType: input.eventType,
          title: input.title,
          body: input.body,
          referenceId: input.referenceId ?? null,
          createdAt: row.created_at,
        },
      });
    }
  }

  subscribeUser(userId: string): Observable<MessageEvent> {
    return this.stream$.asObservable().pipe(
      filter((ev) => ev.userId === userId),
      map((ev) => ({ data: ev.data }) as MessageEvent),
    );
  }

  async listForUser(userId: string, limit = 50, offset = 0) {
    const [items, unread] = await Promise.all([
      this.db.query(
        `SELECT notification_id, channel, event_type, title, body, reference_id, is_read, delivery_status, created_at
         FROM notification_logs
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT $2 OFFSET $3`,
        [userId, limit, offset],
      ),
      this.db.query<{ count: string }>(
        'SELECT COUNT(*) AS count FROM notification_logs WHERE user_id = $1 AND is_read = FALSE',
        [userId],
      ),
    ]);
    return {
      items: items.rows,
      unreadCount: Number(unread.rows[0]?.count ?? 0),
    };
  }

  async markRead(userId: string, notificationId: string) {
    await this.db.query(
      'UPDATE notification_logs SET is_read = TRUE WHERE notification_id = $1 AND user_id = $2',
      [notificationId, userId],
    );
    return { success: true };
  }

  async markAllRead(userId: string) {
    await this.db.query(
      'UPDATE notification_logs SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE',
      [userId],
    );
    return { success: true };
  }
}
