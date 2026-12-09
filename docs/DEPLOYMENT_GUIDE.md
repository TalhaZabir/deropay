# DeroPay — Production Deployment & Compliance Readiness Guide

> **Regulatory & Operational Notice**: Deploying this codebase does **not** automatically confer regulatory authorization to operate a Mobile Financial Service (MFS) or Payment Service Provider (PSP). Before live commercial launch in Bangladesh (or any jurisdiction), obtain formal central bank approval (Bangladesh Bank MFS/PSP license), complete independent penetration testing, PCI-DSS / ISO 27001 / AML-CFT compliance audits, and sign commercial agreements with licensed banking, telecom, and utility partners.

---

## 1. Production Container Architecture
- **API Image**: [apps/api/Dockerfile](file:///c:/Users/pc/Desktop/DeroPay%20(New)/apps/api/Dockerfile) (non-root `deropay` user, healthcheck on `/api/v1/health`)
- **Web Image**: [apps/web/Dockerfile](file:///c:/Users/pc/Desktop/DeroPay%20(New)/apps/web/Dockerfile) (non-root `deropay` user)
- **Compose Stack**: [infra/docker-compose.prod.yml](file:///c:/Users/pc/Desktop/DeroPay%20(New)/infra/docker-compose.prod.yml)

```bash
docker compose -f infra/docker-compose.prod.yml up -d --build
```

## 2. Mandatory Production Environment Hardening
1. Set `NODE_ENV=production` and `ALLOW_DEMO_SEED=false`.
2. Replace all dev secrets in KMS / Vault / Secret Manager:
   - `JWT_ACCESS_SECRET` & `JWT_REFRESH_SECRET` (distinct 256-bit random strings)
   - `QR_HMAC_SECRET` (256-bit HMAC key)
   - `FIELD_ENCRYPTION_KEY` (64-char hex 256-bit AES-GCM key)
3. Terminate TLS 1.3 at a reverse proxy / load balancer (Nginx, Cloudflare, or AWS ALB) with HSTS enabled.
4. Restrict `CORS_ORIGIN` strictly to production HTTPS origins.

## 3. Activating Real External Integrations
Currently, [external-adapters.service.ts](file:///c:/Users/pc/Desktop/DeroPay%20(New)/apps/api/src/modules/adapters/external-adapters.service.ts) runs in `SANDBOX` mode (`is_sandbox_mock = true`):
- **Banking (NPSB / BEFTN / RTGS)**: Implement licensed partner bank mTLS/API adapter when `BANK_ADAPTER_MODE=PRODUCTION`.
- **Telecom Top-Up (GP, Robi, BL, Airtel, TT)**: Connect aggregator API credentials when `TELCO_ADAPTER_MODE=PRODUCTION`.
- **Utility Billers (DESCO, DPDC, Titas, WASA, etc.)**: Connect biller aggregator credentials when `BILLER_ADAPTER_MODE=PRODUCTION`.
- **SMS / Push Notifications**: Configure licensed BD SMS gateway (for OTPs & alerts) and FCM/APNs keys.

## 4. Backups, Monitoring & Reconciliation
- **Database Backups**: Schedule [backup-postgres.sh](file:///c:/Users/pc/Desktop/DeroPay%20(New)/infra/scripts/backup-postgres.sh) or [backup-postgres.ps1](file:///c:/Users/pc/Desktop/DeroPay%20(New)/infra/scripts/backup-postgres.ps1) with encrypted off-site S3 retention and point-in-time recovery (WAL archiving).
- **Automated Reconciliation**: Schedule daily calls to `POST /api/v1/admin/reconcile` and alert immediately if `mismatched_wallets > 0` or `total_ledger_debits != total_ledger_credits`.
