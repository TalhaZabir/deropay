"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const common_1 = require("@nestjs/common");
const testing_1 = require("@nestjs/testing");
const supertest_1 = __importDefault(require("supertest"));
const app_module_1 = require("../src/app.module");
const database_service_1 = require("../src/database/database.service");
const dev_demo_seed_1 = require("../src/database/seeds/dev-demo-seed");
const pglite_pool_1 = require("./pglite-pool");
describe('DeroPay End-to-End Financial Engine & API Acceptance Suite', () => {
    let app;
    let db;
    let customer1Token;
    let customer1WalletId;
    let customer2Token;
    let customer2WalletId;
    let merchantToken;
    let agentToken;
    let adminToken;
    let adminUserId;
    const DEMO_PASS = 'DeroPay@2026!';
    const DEMO_PIN = '12345';
    beforeAll(async () => {
        process.env.NODE_ENV = 'test';
        process.env.ALLOW_DEMO_SEED = 'true';
        const pool = new pglite_pool_1.PglitePoolAdapter();
        db = new database_service_1.DatabaseService(pool);
        const moduleRef = await testing_1.Test.createTestingModule({
            imports: [app_module_1.AppModule],
        })
            .overrideProvider(database_service_1.DatabaseService)
            .useValue(db)
            .compile();
        app = moduleRef.createNestApplication();
        app.setGlobalPrefix('api/v1');
        app.useGlobalPipes(new common_1.ValidationPipe({ whitelist: true, transform: true }));
        await app.init();
        await (0, dev_demo_seed_1.seedDemoData)(db);
        const loginAs = async (phoneNumber) => {
            const res = await (0, supertest_1.default)(app.getHttpServer())
                .post('/api/v1/auth/login')
                .send({ phoneNumber, password: DEMO_PASS, deviceFingerprint: `test-fp-${phoneNumber}` })
                .expect(201);
            return res.body;
        };
        const c1 = await loginAs('+8801711000001');
        customer1Token = c1.accessToken;
        customer1WalletId = c1.user.wallets[0].wallet_id;
        const c2 = await loginAs('+8801711000002');
        customer2Token = c2.accessToken;
        customer2WalletId = c2.user.wallets[0].wallet_id;
        const m = await loginAs('+8801811000003');
        merchantToken = m.accessToken;
        const ag = await loginAs('+8801911000004');
        agentToken = ag.accessToken;
        const ad = await loginAs('+8801611000005');
        adminToken = ad.accessToken;
        adminUserId = ad.user.userId;
    });
    afterAll(async () => {
        await app.close();
    });
    it('Scenario 1-4 & 14: P2P Send Money debits sender once, credits receiver once, posts balanced double-entry fee, and reconciles', async () => {
        const res = await (0, supertest_1.default)(app.getHttpServer())
            .post('/api/v1/transfers/send-money')
            .set('Authorization', `Bearer ${customer1Token}`)
            .set('Idempotency-Key', 'idem-send-001')
            .send({
            recipientPhone: '01711000002',
            amount: '1000.00', // 100,000 paisa + 500 paisa fee = 100,500 paisa
            pin: DEMO_PIN,
            note: 'Dinner split',
        })
            .expect(201);
        expect(res.body.status).toBe('SUCCESSFUL');
        expect(res.body.amount).toBe('100000');
        expect(res.body.fee).toBe('500');
        // Verify exact wallet balances
        const w1 = await db.query('SELECT balance FROM wallets WHERE wallet_id = $1', [customer1WalletId]);
        const w2 = await db.query('SELECT balance FROM wallets WHERE wallet_id = $1', [customer2WalletId]);
        expect(BigInt(w1.rows[0].balance)).toBe(BigInt(2500000 - 100500));
        expect(BigInt(w2.rows[0].balance)).toBe(BigInt(1000000 + 100000));
        // Verify balanced ledger entry
        const detail = await (0, supertest_1.default)(app.getHttpServer())
            .get(`/api/v1/transactions/${res.body.transactionId}`)
            .set('Authorization', `Bearer ${customer1Token}`)
            .expect(200);
        const lines = detail.body.ledgerEntries;
        const debits = lines
            .filter((l) => l.entry_type === 'DEBIT')
            .reduce((acc, l) => acc + BigInt(l.amount), 0n);
        const credits = lines
            .filter((l) => l.entry_type === 'CREDIT')
            .reduce((acc, l) => acc + BigInt(l.amount), 0n);
        expect(debits).toBe(100500n);
        expect(credits).toBe(100500n);
    });
    it('Scenario 6: Duplicate Idempotency-Key replays response without duplicating debit/credit', async () => {
        const before = await db.query('SELECT balance FROM wallets WHERE wallet_id = $1', [customer1WalletId]);
        const replay = await (0, supertest_1.default)(app.getHttpServer())
            .post('/api/v1/transfers/send-money')
            .set('Authorization', `Bearer ${customer1Token}`)
            .set('Idempotency-Key', 'idem-send-001')
            .send({
            recipientPhone: '01711000002',
            amount: '1000.00',
            pin: DEMO_PIN,
        })
            .expect(201);
        expect(replay.body.replayed).toBe(true);
        const after = await db.query('SELECT balance FROM wallets WHERE wallet_id = $1', [customer1WalletId]);
        expect(after.rows[0].balance).toBe(before.rows[0].balance);
        // Different payload with same idempotency key must fail with 409 Conflict
        await (0, supertest_1.default)(app.getHttpServer())
            .post('/api/v1/transfers/send-money')
            .set('Authorization', `Bearer ${customer1Token}`)
            .set('Idempotency-Key', 'idem-send-001')
            .send({
            recipientPhone: '01711000002',
            amount: '500.00',
            pin: DEMO_PIN,
        })
            .expect(409);
    });
    it('Scenario 5 & 7: Insufficient balance rejects transfer atomically with zero ledger postings', async () => {
        const countBefore = await db.query('SELECT COUNT(*) AS cnt FROM journal_entries');
        await (0, supertest_1.default)(app.getHttpServer())
            .post('/api/v1/transfers/send-money')
            .set('Authorization', `Bearer ${customer2Token}`)
            .set('Idempotency-Key', 'idem-insuff-001')
            .send({
            recipientPhone: '01711000001',
            amount: '24000.00', // Exceeds customer2 balance (~11,000 BDT)
            pin: DEMO_PIN,
        })
            .expect(400);
        const countAfter = await db.query('SELECT COUNT(*) AS cnt FROM journal_entries');
        expect(countAfter.rows[0].cnt).toBe(countBefore.rows[0].cnt);
    });
    it('Scenario 8 & QR Anti-Replay: Merchant dynamic QR payment deducts 1.50% MDR and blocks QR replay', async () => {
        const qrRes = await (0, supertest_1.default)(app.getHttpServer())
            .post('/api/v1/qr/generate')
            .set('Authorization', `Bearer ${merchantToken}`)
            .send({ qrType: 'MERCHANT_DYNAMIC', amount: '2000.00' })
            .expect(201);
        const payRes = await (0, supertest_1.default)(app.getHttpServer())
            .post('/api/v1/payments/merchant')
            .set('Authorization', `Bearer ${customer1Token}`)
            .set('Idempotency-Key', 'idem-mrc-001')
            .send({
            qrToken: qrRes.body.qrToken,
            pin: DEMO_PIN,
        })
            .expect(201);
        expect(payRes.body.status).toBe('SUCCESSFUL');
        expect(payRes.body.amount).toBe('200000');
        expect(payRes.body.fee).toBe('3000'); // 1.50% of 200,000 = 3,000 paisa
        // Replay of the same dynamic QR token must be rejected
        await (0, supertest_1.default)(app.getHttpServer())
            .post('/api/v1/payments/merchant')
            .set('Authorization', `Bearer ${customer1Token}`)
            .set('Idempotency-Key', 'idem-mrc-replay')
            .send({
            qrToken: qrRes.body.qrToken,
            pin: DEMO_PIN,
        })
            .expect(400);
        // Tampered QR token must be rejected
        await (0, supertest_1.default)(app.getHttpServer())
            .post('/api/v1/qr/validate')
            .set('Authorization', `Bearer ${customer1Token}`)
            .send({ qrToken: qrRes.body.qrToken.slice(0, -4) + 'AAAA' })
            .expect(400);
    });
    it('Scenario 9: Agent processes authorized Cash-In and Cash-Out with commissions', async () => {
        const cashIn = await (0, supertest_1.default)(app.getHttpServer())
            .post('/api/v1/cash-in')
            .set('Authorization', `Bearer ${agentToken}`)
            .set('Idempotency-Key', 'idem-cin-001')
            .send({ customerPhone: '01711000002', amount: '1000.00', pin: DEMO_PIN })
            .expect(201);
        expect(cashIn.body.status).toBe('SUCCESSFUL');
        const cashOut = await (0, supertest_1.default)(app.getHttpServer())
            .post('/api/v1/cash-out')
            .set('Authorization', `Bearer ${customer2Token}`)
            .set('Idempotency-Key', 'idem-cout-001')
            .send({ agentCode: 'AGT-300400', amount: '500.00', pin: DEMO_PIN })
            .expect(201);
        expect(cashOut.body.status).toBe('SUCCESSFUL');
        expect(cashOut.body.fee).toBe('925'); // 1.85% of 50,000 paisa = 925 paisa
    });
    it('Scenario 11 & 12: Frozen wallet is blocked from transfers and Refunds restore balances via compensating ledger entries', async () => {
        // Customer 1 requests refund on a fresh P2P or Merchant payment
        const pay = await (0, supertest_1.default)(app.getHttpServer())
            .post('/api/v1/payments/merchant')
            .set('Authorization', `Bearer ${customer1Token}`)
            .set('Idempotency-Key', 'idem-mrc-for-refund')
            .send({ merchantCode: 'MRC-100200', amount: '500.00', pin: DEMO_PIN })
            .expect(201);
        const balBeforeRefund = await db.query('SELECT balance FROM wallets WHERE wallet_id = $1', [
            customer1WalletId,
        ]);
        const refundReq = await (0, supertest_1.default)(app.getHttpServer())
            .post('/api/v1/refunds')
            .set('Authorization', `Bearer ${customer1Token}`)
            .send({ transactionId: pay.body.transactionId, reason: 'Item out of stock' })
            .expect(201);
        await (0, supertest_1.default)(app.getHttpServer())
            .post(`/api/v1/refunds/${refundReq.body.refund_id}/approve`)
            .set('Authorization', `Bearer ${merchantToken}`)
            .expect(201);
        const balAfterRefund = await db.query('SELECT balance FROM wallets WHERE wallet_id = $1', [
            customer1WalletId,
        ]);
        expect(BigInt(balAfterRefund.rows[0].balance)).toBe(BigInt(balBeforeRefund.rows[0].balance) + 50000n);
        // Admin freezes customer2 wallet -> transfer fails
        await (0, supertest_1.default)(app.getHttpServer())
            .post(`/api/v1/admin/wallets/${customer2WalletId}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'FROZEN', reason: 'Compliance test' })
            .expect(201);
        await (0, supertest_1.default)(app.getHttpServer())
            .post('/api/v1/transfers/send-money')
            .set('Authorization', `Bearer ${customer2Token}`)
            .set('Idempotency-Key', 'idem-frozen-001')
            .send({ recipientPhone: '01711000001', amount: '100.00', pin: DEMO_PIN })
            .expect(403);
        // Unfreeze for subsequent tests
        await (0, supertest_1.default)(app.getHttpServer())
            .post(`/api/v1/admin/wallets/${customer2WalletId}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'ACTIVE', reason: 'Cleared' })
            .expect(201);
    });
    it('Scenario 13: Concurrent transfers respect serialized wallet locking without balance corruption', async () => {
        const startBal = await db.query('SELECT balance FROM wallets WHERE wallet_id = $1', [
            customer1WalletId,
        ]);
        const results = await Promise.all([1, 2, 3].map((i) => (0, supertest_1.default)(app.getHttpServer())
            .post('/api/v1/transfers/send-money')
            .set('Authorization', `Bearer ${customer1Token}`)
            .set('Idempotency-Key', `idem-conc-${i}`)
            .send({ recipientPhone: '01711000002', amount: '100.00', pin: DEMO_PIN })));
        for (const r of results) {
            expect(r.status).toBe(201);
        }
        const endBal = await db.query('SELECT balance FROM wallets WHERE wallet_id = $1', [
            customer1WalletId,
        ]);
        // Each 100.00 BDT transfer debits 10,000 + 500 fee = 10,500 paisa -> 3 * 10,500 = 31,500
        expect(BigInt(endBal.rows[0].balance)).toBe(BigInt(startBal.rows[0].balance) - 31500n);
    });
    it('Scenario 10 & Immutability: Ledger reconciliation passes 100% and journal_lines cannot be updated/deleted', async () => {
        const recon = await (0, supertest_1.default)(app.getHttpServer())
            .post('/api/v1/admin/reconcile')
            .set('Authorization', `Bearer ${adminToken}`)
            .expect(201);
        expect(recon.body.status).toBe('BALANCED');
        expect(recon.body.mismatched_wallets).toBe(0);
        expect(recon.body.total_ledger_debits).toBe(recon.body.total_ledger_credits);
        // Attempt direct SQL UPDATE on journal_lines must fail via trigger
        await expect(db.query('UPDATE journal_lines SET amount = 1')).rejects.toThrow(/append-only/i);
        // Attempt direct SQL DELETE on audit_logs must fail via trigger
        await expect(db.query('DELETE FROM audit_logs')).rejects.toThrow(/append-only/i);
        // Verify Admin RBAC blocks regular customer from admin endpoints
        await (0, supertest_1.default)(app.getHttpServer())
            .get('/api/v1/admin/overview')
            .set('Authorization', `Bearer ${customer1Token}`)
            .expect(403);
    });
    it('Domain Services: Sandbox Bank Add Money, Mobile Recharge, Bill Payment, and Auth Refresh Token Rotation', async () => {
        // Bank linking & sandbox Add Money
        const banksRes = await (0, supertest_1.default)(app.getHttpServer())
            .get('/api/v1/banks')
            .set('Authorization', `Bearer ${customer1Token}`)
            .expect(200);
        const bankId = banksRes.body.items[0].bank_id;
        const accRes = await (0, supertest_1.default)(app.getHttpServer())
            .post('/api/v1/bank-accounts')
            .set('Authorization', `Bearer ${customer1Token}`)
            .send({
            bankId,
            accountNumber: '110220330440',
            accountType: 'SAVINGS',
            accountHolderName: 'Nusrat Jahan',
        })
            .expect(201);
        const addRes = await (0, supertest_1.default)(app.getHttpServer())
            .post(`/api/v1/bank-accounts/${accRes.body.account_id}/add-money`)
            .set('Authorization', `Bearer ${customer1Token}`)
            .set('Idempotency-Key', 'idem-add-money-1')
            .send({ amount: '1500.00', pin: DEMO_PIN })
            .expect(201);
        expect(addRes.body.isSandboxMock).toBe(true);
        // Mobile Recharge
        const rchRes = await (0, supertest_1.default)(app.getHttpServer())
            .post('/api/v1/recharges')
            .set('Authorization', `Bearer ${customer1Token}`)
            .set('Idempotency-Key', 'idem-rch-1')
            .send({
            operatorCode: 'GP',
            targetPhone: '01711000001',
            connectionType: 'PREPAID',
            amount: '50.00',
            pin: DEMO_PIN,
        })
            .expect(201);
        expect(rchRes.body.status).toBe('SUCCESSFUL');
        // Utility Bill Payment
        const billRes = await (0, supertest_1.default)(app.getHttpServer())
            .post('/api/v1/bills/pay')
            .set('Authorization', `Bearer ${customer1Token}`)
            .set('Idempotency-Key', 'idem-bill-1')
            .send({
            billerCode: 'DESCO',
            consumerAccountNo: 'DESCO-998877',
            amount: '820.00',
            pin: DEMO_PIN,
        })
            .expect(201);
        expect(billRes.body.status).toBe('SUCCESSFUL');
        // Final reconciliation after all transactions
        const finalRecon = await (0, supertest_1.default)(app.getHttpServer())
            .post('/api/v1/admin/reconcile')
            .set('Authorization', `Bearer ${adminToken}`)
            .expect(201);
        expect(finalRecon.body.status).toBe('BALANCED');
        expect(finalRecon.body.mismatched_wallets).toBe(0);
        expect(adminUserId).toBeTruthy();
        // Refresh Token Rotation & Replay Protection
        const loginRes = await (0, supertest_1.default)(app.getHttpServer())
            .post('/api/v1/auth/login')
            .send({ phoneNumber: '01711000001', password: DEMO_PASS, deviceFingerprint: 'rot-fp' })
            .expect(201);
        const oldRefresh = loginRes.body.refreshToken;
        const rotated = await (0, supertest_1.default)(app.getHttpServer())
            .post('/api/v1/auth/refresh')
            .send({ refreshToken: oldRefresh })
            .expect(201);
        expect(rotated.body.accessToken).toBeTruthy();
        expect(rotated.body.refreshToken).not.toBe(oldRefresh);
        // Replaying old refresh token must fail and revoke family
        await (0, supertest_1.default)(app.getHttpServer())
            .post('/api/v1/auth/refresh')
            .send({ refreshToken: oldRefresh })
            .expect(401);
        await (0, supertest_1.default)(app.getHttpServer())
            .post('/api/v1/auth/refresh')
            .send({ refreshToken: rotated.body.refreshToken })
            .expect(401);
    });
});
