import { LedgerEntryType } from '@deropay/shared';
import { CryptoService } from '../../common/crypto/crypto.service';
import { DatabaseService } from '../database.service';
import { runSqlMigrations } from '../run-migrations';
import { LedgerService } from '../../modules/ledger/ledger.service';

/**
 * Development-only demo dataset seeder.
 * Guarded strictly against running in production environments.
 */
export async function seedDemoData(db: DatabaseService) {
  // Blocked in production unless DEMO_MODE=true is set explicitly (public demo hosting).
  const demoMode = process.env.DEMO_MODE === 'true';
  if ((process.env.NODE_ENV === 'production' && !demoMode) || process.env.ALLOW_DEMO_SEED === 'false') {
    throw new Error('Demo seeding is disabled. Set DEMO_MODE=true only for non-production demo hosting.');
  }

  await runSqlMigrations(db);
  const crypto = new CryptoService();
  const ledger = new LedgerService(db);

  const demoPass = process.env.DEMO_SEED_PASSWORD || 'DeroPay@2026!';
  const demoPin = process.env.DEMO_SEED_PIN || '12345';
  const passHash = await crypto.hashSecret(demoPass);
  const pinHash = await crypto.hashSecret(demoPin);

  const demoAccounts = [
    {
      name: 'Nusrat Jahan',
      phone: '+8801711000001',
      email: 'nusrat@deropay.demo',
      nid: '1996100000001',
      tier: 'STANDARD',
      initialBalanceMinor: 2500000n, // 25,000.00 BDT
      roleType: 'CUSTOMER',
    },
    {
      name: 'Tanvir Hasan',
      phone: '+8801711000002',
      email: 'tanvir@deropay.demo',
      nid: '1994100000002',
      tier: 'STANDARD',
      initialBalanceMinor: 1000000n, // 10,000.00 BDT
      roleType: 'CUSTOMER',
    },
    {
      name: 'Desh Mart Retail',
      phone: '+8801811000003',
      email: 'merchant@deropay.demo',
      nid: '1990100000003',
      tier: 'ENHANCED',
      initialBalanceMinor: 5000000n, // 50,000.00 BDT
      roleType: 'MERCHANT',
    },
    {
      name: 'Karim Telecom Agent',
      phone: '+8801911000004',
      email: 'agent@deropay.demo',
      nid: '1988100000004',
      tier: 'ENHANCED',
      initialBalanceMinor: 15000000n, // 150,000.00 BDT agent liquidity
      roleType: 'AGENT',
    },
    {
      name: 'DeroPay Super Admin',
      phone: '+8801611000005',
      email: 'admin@deropay.demo',
      nid: '1985100000005',
      tier: 'ENHANCED',
      initialBalanceMinor: 100000n,
      roleType: 'SUPER_ADMIN',
    },
    {
      name: 'Support Specialist',
      phone: '+8801511000006',
      email: 'support@deropay.demo',
      nid: '1992100000006',
      tier: 'STANDARD',
      initialBalanceMinor: 100000n,
      roleType: 'SUPPORT_AGENT',
    },
  ];

  await db.withTransaction(async (client) => {
    for (const acc of demoAccounts) {
      const exists = await client.query<{ user_id: string }>(
        'SELECT user_id FROM users WHERE phone_number = $1',
        [acc.phone],
      );
      if (exists.rows[0]) continue;

      const uRes = await client.query<{ user_id: string }>(
        `INSERT INTO users (full_name, phone_number, email, nid_number, date_of_birth, status, kyc_tier)
         VALUES ($1, $2, $3, $4, '1995-01-15', 'ACTIVE', $5) RETURNING user_id`,
        [acc.name, acc.phone, acc.email, acc.nid, acc.tier],
      );
      const userId = uRes.rows[0].user_id;

      await client.query(
        `INSERT INTO user_credentials (user_id, password_hash, pin_hash, pin_updated_at)
         VALUES ($1, $2, $3, NOW())`,
        [userId, passHash, pinHash],
      );
      await client.query('INSERT INTO user_preferences (user_id) VALUES ($1)', [userId]);
      await client.query('INSERT INTO notification_preferences (user_id) VALUES ($1)', [userId]);

      const wRes = await client.query<{ wallet_id: string }>(
        `INSERT INTO wallets (user_id, balance, currency, status)
         VALUES ($1, $2, 'BDT', 'ACTIVE') RETURNING wallet_id`,
        [userId, acc.initialBalanceMinor.toString()],
      );
      const walletId = wRes.rows[0].wallet_id;

      await client.query(
        `INSERT INTO ledger_accounts (account_code, account_name, account_category, normal_balance, wallet_id, currency, is_system)
         VALUES ($1, $2, 'LIABILITY', 'CREDIT', $3, 'BDT', FALSE)`,
        [`USER_WALLET:${walletId}`, `${acc.name} (BDT Wallet)`, walletId],
      );

      // Post balanced treasury funding entry so ledger always reconciles 100%
      await ledger.postJournalEntry(client, {
        transactionId: null,
        referenceNo: `SEED-INIT-${acc.phone.slice(-4)}`,
        description: `Demo development opening float for ${acc.name}`,
        lines: [
          {
            accountCode: 'SYS:TREASURY_POOL',
            entryType: LedgerEntryType.DEBIT,
            amount: acc.initialBalanceMinor,
            currency: 'BDT',
          },
          {
            walletId,
            entryType: LedgerEntryType.CREDIT,
            amount: acc.initialBalanceMinor,
            currency: 'BDT',
          },
        ],
      });

      if (acc.roleType === 'MERCHANT') {
        await client.query(
          `INSERT INTO merchants (user_id, business_name, category, merchant_code, verification_status, settlement_model, commission_rate_bps)
           VALUES ($1, 'Desh Mart Retail', 'Supermarket & Grocery', 'MRC-100200', 'APPROVED', 'T_PLUS_1', 150)`,
          [userId],
        );
      }

      if (acc.roleType === 'AGENT') {
        const agRes = await client.query<{ agent_id: string }>(
          `INSERT INTO agents (user_id, agent_code, location, verification_status, daily_limit, commission_rate_bps)
           VALUES ($1, 'AGT-300400', 'Dhanmondi 27, Dhaka', 'APPROVED', 50000000, 40) RETURNING agent_id`,
          [userId],
        );
        await client.query(
          `INSERT INTO agent_locations (agent_id, division, district, thana_area, address_line)
           VALUES ($1, 'Dhaka', 'Dhaka', 'Dhanmondi', 'House 14, Road 27, Dhanmondi, Dhaka 1209')`,
          [agRes.rows[0].agent_id],
        );
      }

      if (acc.roleType === 'SUPER_ADMIN' || acc.roleType === 'SUPPORT_AGENT') {
        const roleRes = await client.query<{ role_id: string }>(
          'SELECT role_id FROM admin_roles WHERE role_name = $1',
          [acc.roleType],
        );
        await client.query(
          `INSERT INTO admin_users (user_id, role_id, department) VALUES ($1, $2, $3)`,
          [userId, roleRes.rows[0].role_id, acc.roleType === 'SUPER_ADMIN' ? 'Executive' : 'Customer Care'],
        );
      }
    }
  });
}

if (require.main === module) {
  const db = new DatabaseService();
  seedDemoData(db)
    .then(() => {
      console.log('Demo seed completed.');
      return db.onModuleDestroy();
    })
    .catch((err) => {
      console.error('Demo seed failed:', err);
      process.exit(1);
    });
}
