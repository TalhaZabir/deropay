import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import {
  calculateBpsFee,
  formatMinorUnits,
  normalizeBdPhone,
  parseAmountToMinorUnits,
} from '@deropay/shared';
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/database/database.service';
import { seedDemoData } from '../src/database/seeds/dev-demo-seed';
import { PglitePoolAdapter } from './pglite-pool';

describe('DeroPay Shared Utils, Security, KYC, Settlements & Support Suite', () => {
  let app: INestApplication;
  let db: DatabaseService;

  let c1Token: string;
  let c2Token: string;
  let merchantToken: string;
  let adminToken: string;
  let supportToken: string;

  const DEMO_PASS = 'DeroPay@2026!';
  const DEMO_PIN = '12345';

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_DEMO_SEED = 'true';

    const pool = new PglitePoolAdapter();
    db = new DatabaseService(pool);

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DatabaseService)
      .useValue(db)
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    await seedDemoData(db);

    const loginAs = async (phoneNumber: string) => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ phoneNumber, password: DEMO_PASS, deviceFingerprint: `sec-fp-${phoneNumber}` })
        .expect(201);
      return res.body.accessToken as string;
    };

    c1Token = await loginAs('+8801711000001');
    c2Token = await loginAs('+8801711000002');
    merchantToken = await loginAs('+8801811000003');
    adminToken = await loginAs('+8801611000005');
    supportToken = await loginAs('+8801511000006');
  });

  afterAll(async () => {
    await app.close();
  });

  it('Shared Utilities: Integer minor-unit parsing, formatting, bps fees & BD phone normalization', () => {
    expect(parseAmountToMinorUnits('1250.50')).toBe(125050n);
    expect(parseAmountToMinorUnits('100')).toBe(10000n);
    expect(() => parseAmountToMinorUnits('0')).toThrow();
    expect(() => parseAmountToMinorUnits('-50')).toThrow();
    expect(formatMinorUnits(125050n, 'BDT', 'en')).toBe('৳1,250.50');
    expect(formatMinorUnits(125050n, 'BDT', 'bn')).toBe('৳১,২৫০.৫০');
    expect(calculateBpsFee(50000n, 0n, 185)).toBe(925n);
    expect(normalizeBdPhone('01711-000-001')).toBe('+8801711000001');
    expect(normalizeBdPhone('8801711000001')).toBe('+8801711000001');
    expect(() => normalizeBdPhone('01111000001')).toThrow();
  });

  it('OTP Registration, KYC Tier Limits & Admin KYC Upgrade', async () => {
    const otpReq = await request(app.getHttpServer())
      .post('/api/v1/auth/register/request-otp')
      .send({ phoneNumber: '01799000099', purpose: 'REGISTER' })
      .expect(201);

    const regRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register/verify')
      .send({
        phoneNumber: '01799000099',
        otp: otpReq.body.devOtpPreview,
        fullName: 'Farhana Akter',
        password: 'StrongPassword1!',
        pin: '54321',
      })
      .expect(201);

    const newUserToken = regRes.body.accessToken;

    // Fund new user with 10,000 BDT from customer 1
    await request(app.getHttpServer())
      .post('/api/v1/transfers/send-money')
      .set('Authorization', `Bearer ${c1Token}`)
      .set('Idempotency-Key', 'idem-fund-farhana')
      .send({ recipientPhone: '01799000099', amount: '10000.00', pin: DEMO_PIN })
      .expect(201);

    // BASIC tier limit per_txn_max is 5,000 BDT -> 6,000 BDT transfer must be rejected
    await request(app.getHttpServer())
      .post('/api/v1/transfers/send-money')
      .set('Authorization', `Bearer ${newUserToken}`)
      .set('Idempotency-Key', 'idem-basic-exceed')
      .send({ recipientPhone: '01711000002', amount: '6000.00', pin: '54321' })
      .expect(400);

    // Submit KYC and approve via Admin
    const kycSub = await request(app.getHttpServer())
      .post('/api/v1/kyc/submit')
      .set('Authorization', `Bearer ${newUserToken}`)
      .send({
        nidNumber: '1999887766554',
        fullNameSubmitted: 'Farhana Akter',
        dateOfBirth: '1999-03-20',
        presentAddress: 'Uttara, Dhaka',
        permanentAddress: 'Comilla',
        documents: [{ docType: 'NID_FRONT', storageKey: 'nid-front.jpg' }],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/admin/kyc/${kycSub.body.kycId}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'APPROVED', kycTier: 'STANDARD' })
      .expect(201);

    // Now STANDARD tier allows 6,000 BDT transfer!
    const okRes = await request(app.getHttpServer())
      .post('/api/v1/transfers/send-money')
      .set('Authorization', `Bearer ${newUserToken}`)
      .set('Idempotency-Key', 'idem-std-ok')
      .send({ recipientPhone: '01711000002', amount: '6000.00', pin: '54321' })
      .expect(201);
    expect(okRes.body.status).toBe('SUCCESSFUL');
  });

  it('Security: 5 consecutive wrong PIN attempts lock transaction PIN even against valid PIN', async () => {
    for (let i = 1; i <= 5; i++) {
      await request(app.getHttpServer())
        .post('/api/v1/transfers/send-money')
        .set('Authorization', `Bearer ${c2Token}`)
        .set('Idempotency-Key', `idem-bad-pin-${i}`)
        .send({ recipientPhone: '01711000001', amount: '50.00', pin: '99999' })
        .expect(401);
    }

    // 6th attempt even with CORRECT PIN must return 403 Forbidden (Locked)
    await request(app.getHttpServer())
      .post('/api/v1/transfers/send-money')
      .set('Authorization', `Bearer ${c2Token}`)
      .set('Idempotency-Key', 'idem-locked-pin-6')
      .send({ recipientPhone: '01711000001', amount: '50.00', pin: DEMO_PIN })
      .expect(403);
  });

  it('Request Money, Merchant Settlement, Admin Reversal, PDF Receipt, CSV Export, Support & Audit Hash Chain', async () => {
    // Request Money (Customer 2 requests from Customer 1; Customer 1 accepts)
    const reqMoney = await request(app.getHttpServer())
      .post('/api/v1/transfers/requests')
      .set('Authorization', `Bearer ${c2Token}`)
      .send({ payerPhone: '01711000001', amount: '200.00', note: 'Shared Uber' })
      .expect(201);

    const accRes = await request(app.getHttpServer())
      .post(`/api/v1/transfers/requests/${reqMoney.body.request_id}/accept`)
      .set('Authorization', `Bearer ${c1Token}`)
      .send({ pin: DEMO_PIN })
      .expect(201);
    expect(accRes.body.status).toBe('SUCCESSFUL');

    // PDF Receipt & CSV Statement
    const pdfRes = await request(app.getHttpServer())
      .get(`/api/v1/transactions/${accRes.body.transactionId}/receipt.pdf`)
      .set('Authorization', `Bearer ${c1Token}`)
      .expect(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');

    const csvRes = await request(app.getHttpServer())
      .get('/api/v1/statements/export.csv')
      .set('Authorization', `Bearer ${c1Token}`)
      .expect(200);
    expect(csvRes.text).toContain('reference_no,txn_type,status');

    // Admin Transaction Reversal
    const revRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/transactions/${accRes.body.transactionId}/reverse`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Duplicate charge review' })
      .expect(201);
    expect(revRes.body.status).toBe('REVERSED');

    // Merchant Links Bank & Requests Settlement -> Admin Settles
    const banksRes = await request(app.getHttpServer())
      .get('/api/v1/banks')
      .set('Authorization', `Bearer ${merchantToken}`)
      .expect(200);
    const mBankAcc = await request(app.getHttpServer())
      .post('/api/v1/bank-accounts')
      .set('Authorization', `Bearer ${merchantToken}`)
      .send({
        bankId: banksRes.body.items[0].bank_id,
        accountNumber: '998877665544',
        accountType: 'CURRENT',
        accountHolderName: 'Desh Mart Retail',
      })
      .expect(201);

    const settleReq = await request(app.getHttpServer())
      .post('/api/v1/merchants/settlements')
      .set('Authorization', `Bearer ${merchantToken}`)
      .send({ bankAccountId: mBankAcc.body.account_id, amount: '5000.00' })
      .expect(201);

    const settled = await request(app.getHttpServer())
      .post(`/api/v1/admin/settlements/${settleReq.body.settlement_id}/settle`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);
    expect(settled.body.status).toBe('SUCCESSFUL');

    // Support Ticket & Restricted Support Role
    const ticket = await request(app.getHttpServer())
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${c1Token}`)
      .send({ category: 'GENERAL', subject: 'Receipt help', message: 'Need copy' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/support/tickets/${ticket.body.ticket_id}/reply`)
      .set('Authorization', `Bearer ${supportToken}`)
      .send({ message: 'You can download PDF receipts anytime.', status: 'RESOLVED' })
      .expect(201);

    // Support agent is restricted from finance/admin endpoints
    await request(app.getHttpServer())
      .post('/api/v1/admin/reconcile')
      .set('Authorization', `Bearer ${supportToken}`)
      .expect(403);

    // Verify hash-chained audit logs & full ledger reconciliation
    const auditRes = await request(app.getHttpServer())
      .get('/api/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(auditRes.body.items.length).toBeGreaterThanOrEqual(3);

    const recon = await request(app.getHttpServer())
      .post('/api/v1/admin/reconcile')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);
    expect(recon.body.status).toBe('BALANCED');
    expect(recon.body.mismatched_wallets).toBe(0);
  });
});
