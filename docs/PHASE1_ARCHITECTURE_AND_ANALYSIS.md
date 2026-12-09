# DeroPay — Phase 1: Analysis & System Architecture

## 1. Repository & Environment Analysis

### 1.1 Workspace Inspection
- **Repository Path**: `c:\Users\pc\Desktop\DeroPay (New)` (greenfield empty workspace; no existing source code or external ER image file attached).
- **ER Baseline**: Derived directly and faithfully from all 7 foundational entities, attributes, keys, and constraints defined in Section 2 of the specification, extended per Section 3 and augmented with 14 supporting operational entities in [DATABASE_SCHEMA.md](file:///c:/Users/pc/Desktop/DeroPay%20(New)/docs/DATABASE_SCHEMA.md).

### 1.2 Local Runtime Environment Check
| Tool / Runtime | Status | Version / Notes |
| :--- | :--- | :--- |
| **Node.js & npm** | Installed | `v24.15.0` / `npm 11.12.1` |
| **Python** | Installed | `3.13.14` |
| **Docker CLI** | Installed (Daemon Stopped) | `29.8.2` (`dockerDesktopLinuxEngine` pipe inactive until Docker Desktop is started) |
| **Flutter SDK** | Not Installed | `flutter` not present on PATH or standard `C:\flutter` / `C:\src\flutter` paths |
| **PostgreSQL CLI (`psql`)** | Not Installed Locally | Will run PostgreSQL 16 + Redis 7 via Docker Compose |

> **Architectural Decision on Customer Mobile App**: Because Node.js v24 is available locally while the Flutter SDK is absent, we recommend building the **Customer Mobile Application as a responsive, mobile-first Next.js PWA (`/mobile` portal with bottom navigation: Home, Payments, History, Notifications, Profile, WebAuthn biometric passkey support, and QR scanner/generator)** alongside the Merchant, Agent, and Super Admin dashboards—all talking to the centralized **NestJS REST API**. If you also want a Dart/Flutter client codebase generated under `apps/mobile-flutter` for future compilation once Flutter is installed, we can include that as well.

---

## 2. Target Monorepo & Technical Architecture

```text
deropay/
├── apps/
│   ├── api/                  # NestJS + TypeScript REST API, Transaction Engine, Double-Entry Ledger, SSE/WS
│   ├── web/                  # Next.js 15 + TypeScript + Tailwind CSS (Red & White DeroPay Theme)
│   │   ├── /                 # Public Landing & Portal Switcher
│   │   ├── /app/*            # Customer Mobile-First App (Home, Payments, History, Notifications, Profile)
│   │   ├── /merchant/*       # Merchant Dashboard (QR, Sales Analytics, Staff, Refunds, Settlements)
│   │   ├── /agent/*          # Agent Dashboard (Cash-In, Cash-Out, Liquidity, Commissions)
│   │   ├── /admin/*          # Super Admin Dashboard (KYC, Users, Ledger Reconciliation, Risk, Settings)
│   │   └── /support/*        # Restricted Customer Support & Dispute Resolution Portal
│   └── mobile-flutter/       # (Optional) Clean-architecture Flutter client consuming /api/v1
├── packages/
│   └── shared/               # Shared DTO schemas (Zod), currency/paisa formatters, error codes, i18n (en/bn)
├── infra/
│   ├── docker-compose.yml    # PostgreSQL 16, Redis 7, MinIO (S3-compatible KYC/receipt storage), Mailpit
│   └── postgres/init.sql     # Extensions & immutability triggers
├── assets/brand/             # Original DeroPay Red & White SVG logo & mark
└── docs/                     # Phase docs, schema, ER diagram, API & deployment guides
```

### 2.1 Technology Stack
- **Backend Core**: Node.js 24, NestJS, TypeScript, Prisma ORM + native PostgreSQL `SELECT ... FOR UPDATE` SQL transactions, Zod/class-validator DTO validation, Swagger/OpenAPI (`/api/docs`).
- **Database & Cache**: PostgreSQL 16 (ACID transactions, `BIGINT` minor units, hash-chained `audit_logs`, immutable `journal_lines`), Redis 7 (rate limiting, OTP throttling, BullMQ background jobs for notifications/settlements/reconciliation).
- **Real-Time & Storage**: Server-Sent Events (SSE) / WebSockets for instant wallet balance & payment notifications; S3-compatible local adapter / MinIO for KYC documents & generated PDF receipts.
- **External Integrations (Modular Adapter Pattern)**:
  - `BankGatewayAdapter` (Development Sandbox Mock Adapter + clear interface for real BEFTN/NPSB/RTGS bank integration; marked `is_sandbox_mock = true` so mock transactions are never misrepresented as real bank settlements).
  - `TelcoRechargeAdapter` (Configurable operators: GP, Robi, Banglalink, Teletalk, Airtel — sandbox adapter).
  - `UtilityBillerAdapter` (Electricity, Gas, Water, Internet, Education, TV — sandbox adapter).
  - `NotificationDispatcher` (In-App + Web Push + Console/Mailpit SMS & Email adapters).

---

## 3. Financial Transaction Engine & Double-Entry Accounting

### 3.1 15-Step Atomic Transaction Lifecycle
Every monetary movement executes inside `TransactionEngineService.execute()`:
1. **Receive Request** with mandatory `Idempotency-Key` header.
2. **Idempotency Check**: Verify `idempotency_keys`; return cached response if same key & matching payload hash, reject `409 Conflict` if payload differs.
3. **Authenticate User**: Validate short-lived JWT access token and active `user_sessions` record.
4. **Verify Authorization & PIN/OTP**: Verify Argon2id transaction PIN (enforcing max 5 failed attempts lockout) and step-up OTP if triggered by risk rules.
5. **Validate Wallets & Entities**: Confirm sender/receiver wallets, merchant, agent, or biller exist and match `txn_type` rules.
6. **Check Wallet Status**: Reject if any involved wallet is `FROZEN` or `CLOSED`, or user is `SUSPENDED` / `LOCKED`.
7. **Deterministic Row Locking**: Lock `wallets` rows in ascending `wallet_id` order via `SELECT ... FROM wallets WHERE wallet_id IN (...) ORDER BY wallet_id FOR UPDATE`.
8. **Calculate Fees & Commissions**: Compute exact integer `paisa` fee from active `fee_structures` and agent commission from `agents.commission_rate_bps`.
9. **Enforce Transaction Limits**: Validate per-txn min/max, daily count/volume, and monthly volume against `transaction_limits` for the user's `kyc_tier`.
10. **Run Fraud & Velocity Risk Checks**: Evaluate `risk_rules` (rapid cash-in/cash-out, velocity spike, abnormal amount, device mismatch); block or flag `fraud_alerts`.
11. **Check Available Balance**: Verify `wallet.balance - active_holds >= amount + fee` (strictly disallowing negative balances).
12. **Create Transaction & Status History**: Insert `transactions` (`PROCESSING` -> `SUCCESSFUL`) and `transaction_status_history`.
13. **Post Balanced Double-Entry Journal**: Insert `journal_entries` + balanced `journal_lines` (`SUM(DEBIT) == SUM(CREDIT)`).
14. **Update Cached Wallet Balances**: Update `wallets.balance` atomically within the same DB transaction and commit.
15. **Post-Commit Side Effects**: Enqueue real-time notifications (`notification_logs` + SSE), generate digital receipt payload, and save idempotency result.

### 3.2 Chart of Accounts & Double-Entry Posting Matrix

| Ledger Account Code | Category | Normal Balance | Purpose |
| :--- | :--- | :--- | :--- |
| `SYS:TREASURY_POOL` | `ASSET` | `DEBIT` | Backing custody pool for e-money float |
| `SYS:BANK_CLEARING` | `ASSET` | `DEBIT` | Inbound/outbound bank clearing bridge |
| `SYS:TELCO_CLEARING` | `LIABILITY` | `CREDIT` | Payable to mobile recharge aggregators |
| `SYS:BILLER_CLEARING` | `LIABILITY` | `CREDIT` | Payable to utility billers |
| `SYS:FEE_REVENUE` | `REVENUE` | `CREDIT` | DeroPay platform transaction fees |
| `SYS:AGENT_COMM_EXPENSE` | `EXPENSE` | `DEBIT` | Agent commission expense |
| `USER_WALLET:<wallet_id>` | `LIABILITY` | `CREDIT` | Customer / Merchant / Agent wallet liability |
| `AGENT_COMM:<agent_id>` | `LIABILITY` | `CREDIT` | Accrued payable commissions (or credited to agent wallet) |

#### Posting Rules by Transaction Type (Example: `amount = A`, `fee = F`, `commission = C`)
1. **Send Money (`SEND_MONEY`)**:
   - `DEBIT` Sender Wallet: `A + F`
   - `CREDIT` Receiver Wallet: `A`
   - `CREDIT` `SYS:FEE_REVENUE`: `F` *(if F > 0)*
2. **Cash In (`CASH_IN`)**:
   - `DEBIT` Agent Wallet: `A`
   - `CREDIT` Customer Wallet: `A`
   - *(Commission)* `DEBIT` `SYS:AGENT_COMM_EXPENSE`: `C` | `CREDIT` Agent Wallet (or `AGENT_COMM`): `C`
3. **Cash Out (`CASH_OUT`)**:
   - `DEBIT` Customer Wallet: `A + F`
   - `CREDIT` Agent Wallet: `A`
   - `CREDIT` `SYS:FEE_REVENUE`: `F`
   - *(Commission)* `DEBIT` `SYS:AGENT_COMM_EXPENSE`: `C` | `CREDIT` Agent Wallet: `C`
4. **Add Money from Bank (`ADD_MONEY`)**:
   - `DEBIT` `SYS:BANK_CLEARING`: `A`
   - `CREDIT` Customer Wallet: `A`
5. **Bank Transfer (`BANK_TRANSFER`)**:
   - `DEBIT` Customer Wallet: `A + F`
   - `CREDIT` `SYS:BANK_CLEARING`: `A`
   - `CREDIT` `SYS:FEE_REVENUE`: `F`
6. **Merchant Payment (`MERCHANT_PAYMENT`)**:
   - `DEBIT` Customer Wallet: `A`
   - `CREDIT` Merchant Wallet: `A - F` *(MDR fee)*
   - `CREDIT` `SYS:FEE_REVENUE`: `F`
7. **Mobile Recharge (`MOBILE_RECHARGE`)** / **Bill Payment (`BILL_PAYMENT`)**:
   - `DEBIT` Customer Wallet: `A + F`
   - `CREDIT` `SYS:TELCO_CLEARING` / `SYS:BILLER_CLEARING`: `A`
   - `CREDIT` `SYS:FEE_REVENUE`: `F`
8. **Refund / Reversal (`REFUND` / `REVERSAL`)**:
   - Compensating inverse journal entry referencing original `transaction_id` (never mutates original `journal_lines`).

---

## 4. Security & Localization Architecture

### 4.1 Security Controls
- **Hashing**: Argon2id for user passwords and 5-digit/6-digit transaction PINs; SHA-256 for OTPs, refresh tokens, QR nonces, and audit log hash chaining (`entry_hash = SHA256(prev_hash || payload)`).
- **Session & Token Architecture**: Short-lived JWT Access Token (15m) + Rotating Refresh Token (7d) stored hashed in `user_sessions` with `token_family_id` reuse detection (auto-revokes entire token family on stolen token replay).
- **QR Tampering & Replay Protection**: QR codes encode `{ qrId, merchantCode/targetMask, type, amount?, exp, nonce, sig }` where `sig = HMAC-SHA256(QR_SECRET, canonicalPayload)` and `nonce` is single-use for dynamic/payment-request QRs. **Never exposes `wallet_id` or phone numbers unnecessarily.**
- **Field-Level Encryption**: AES-256-GCM utility for sensitive PII/credentials at rest (`nid_number` hash index + encrypted copy where needed, bank integration metadata).

### 4.2 Launch Market Defaults (Bangladesh)
- **Currency**: `BDT` (`৳`), minor unit `paisa` (`100 paisa = 1 BDT`).
- **Phone Validation**: `+8801[3-9]\d{8}` (E.164 `+880` normalized).
- **Languages**: `en` (English) and `bn` (Bangla) translation dictionaries with localized date/time (`Asia/Dhaka`, UTC+6) and number formatting.
- **Regulatory Note**: Limits, KYC tiers (`BASIC`, `STANDARD`, `ENHANCED`), and AML thresholds live in configurable `transaction_limits` and `system_settings` tables. Formal Bangladesh Bank PSP/MFS licensing, AML/CFT compliance audit, and production banking agreements are required before live commercial launch.

---

## 5. User Roles & RBAC Permission Matrix

| Capability / Module | `CUSTOMER` | `MERCHANT` / `STAFF` | `AGENT` | `SUPPORT_AGENT` | `FINANCE_ADMIN` | `COMPLIANCE_OFFICER` | `SUPER_ADMIN` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Wallet, P2P Send, Recharge, Bills, QR Pay | Own | Own | Own | — | — | — | View |
| Merchant QR, Sales Analytics, Refunds | — | Own (`STAFF`: limited) | — | — | View | — | Full |
| Merchant Settlement Request | — | Owner only | — | — | Approve/Settle | — | Full |
| Agent Cash-In / Cash-Out & Liquidity | — | — | Own | — | View | — | Full |
| KYC Review & Account Freeze/Suspend | — | — | — | View | — | Full | Full |
| Fraud Alerts & Risk Rule Investigation | — | — | — | View | View | Full | Full |
| Support Tickets & Dispute Triage | Own | Own | Own | Full | View | View | Full |
| Fee Structures, Limits & Ledger Reconcile | — | — | — | — | Full | View | Full |
| Admin Users, Roles & System Settings | — | — | — | — | — | — | Full |
