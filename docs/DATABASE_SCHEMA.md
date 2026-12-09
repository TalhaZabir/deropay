# DeroPay — Finalized PostgreSQL Database Schema & Updated ER Diagram

> **Monetary Precision Standard**: All monetary values (`balance`, `amount`, `fee`, `limit_amount`, `commission_amount`, `settlement_amount`) are stored as **`BIGINT` integer minor units** (`paisa` for BDT, where `100` minor units = `1.00 BDT`). **No `FLOAT`, `REAL`, or `DOUBLE PRECISION` columns exist anywhere in the schema.**

> **ER Diagram Preservation Note**: No external ER image file was present in the initial empty repository, so the 7 foundational entities, attributes, keys, and constraints specified in Section 2 (`User`, `Wallet`, `Transaction`, `Merchant`, `Agent`, `Bank`, `Bank_Account`) are preserved verbatim as the core relational foundation and extended cleanly.

---

## 1. Updated Entity-Relationship (ER) Diagram

```mermaid
erDiagram
    users ||--o{ wallets : owns
    users ||--o| merchants : "operates_as"
    users ||--o| agents : "operates_as"
    users ||--o{ bank_accounts : links
    users ||--|| user_credentials : secures
    users ||--o{ otp_verifications : verifies
    users ||--o{ user_sessions : holds
    users ||--o{ registered_devices : trusts
    users ||--o{ kyc_applications : submits
    users ||--o{ saved_beneficiaries : saves
    users ||--o{ notification_logs : receives
    users ||--o{ support_tickets : opens
    users ||--|| user_preferences : configures

    banks ||--o{ bank_accounts : hosts
    banks ||--o{ bank_integrations : connects
    bank_accounts ||--o{ bank_transfers : sources_or_targets

    wallets ||--o{ transactions : "sender_wallet"
    wallets ||--o{ transactions : "receiver_wallet"
    wallets ||--o{ wallet_holds : locks
    wallets ||--|| ledger_accounts : "maps_to_ledger"

    merchants ||--o{ transactions : receives
    merchants ||--o{ merchant_qr_codes : generates
    merchants ||--o{ merchant_settlements : settles
    merchants ||--o{ merchant_staff : employs

    agents ||--o{ transactions : processes
    agents ||--o{ agent_commissions : earns
    agents ||--o{ agent_locations : operates_at
    agents ||--o{ agent_liquidity_logs : tracks

    transactions ||--o{ transaction_status_history : tracks
    transactions ||--o| journal_entries : posts_to
    transactions ||--o{ refunds : spawns
    transactions ||--o{ disputes : triggers
    transactions ||--o{ fraud_alerts : flags

    journal_entries ||--o{ journal_lines : contains
    ledger_accounts ||--o{ journal_lines : records

    kyc_applications ||--o{ kyc_documents : attaches
    kyc_applications ||--o{ kyc_verification_history : logs

    billers ||--o{ bill_payments : receives
    billers ||--o{ saved_bill_accounts : links
    mobile_operators ||--o{ recharge_packages : offers
    mobile_operators ||--o{ mobile_recharges : fulfills

    admin_users ||--o{ audit_logs : performs
    admin_roles ||--o{ admin_users : assigns
    admin_roles ||--o{ admin_role_permissions : grants
    admin_permissions ||--o{ admin_role_permissions : defines
```

---

## 2. Core Foundational Entities (Preserved from Section 2)

| Table | Primary Key | Key Columns & Types | Constraints & Foreign Keys |
| :--- | :--- | :--- | :--- |
| **`users`** | `user_id` (`UUID`) | `full_name` (`VARCHAR(150)`), `phone_number` (`VARCHAR(20)`), `email` (`VARCHAR(150)`), `nid_number` (`VARCHAR(30)`), `date_of_birth` (`DATE`), `registered_at` (`TIMESTAMPTZ`), `status` (`VARCHAR(25)` — `PENDING_KYC`, `ACTIVE`, `SUSPENDED`, `LOCKED`, `DEACTIVATED`), `kyc_tier` (`VARCHAR(20)`), `profile_image_url` (`TEXT`) | `UNIQUE (phone_number)`, `UNIQUE (nid_number)`, `UNIQUE (email)` (partial where non-null) |
| **`wallets`** | `wallet_id` (`UUID`) | `user_id` (`UUID`), `balance` (`BIGINT` default `0`), `currency` (`CHAR(3)` default `'BDT'`), `status` (`VARCHAR(20)` — `ACTIVE`, `FROZEN`, `CLOSED`), `created_at` (`TIMESTAMPTZ`), `updated_at` (`TIMESTAMPTZ`) | `FK user_id -> users(user_id)`, **`UNIQUE (user_id, currency)`**, `CHECK (balance >= 0)` |
| **`transactions`** | `transaction_id` (`UUID`) | `reference_no` (`VARCHAR(40)`), `sender_wallet_id` (`UUID NULL`), `receiver_wallet_id` (`UUID NULL`), `merchant_id` (`UUID NULL`), `agent_id` (`UUID NULL`), `amount` (`BIGINT`), `fee` (`BIGINT` default `0`), `currency` (`CHAR(3)` default `'BDT'`), `txn_type` (`VARCHAR(30)`), `status` (`VARCHAR(25)` — `PENDING`, `PROCESSING`, `SUCCESSFUL`, `FAILED`, `REVERSED`, `REFUNDED`), `idempotency_key` (`VARCHAR(100)`), `note` (`TEXT`), `txn_time` (`TIMESTAMPTZ`) | `FK sender_wallet_id -> wallets(wallet_id)`, `FK receiver_wallet_id -> wallets(wallet_id)`, `FK merchant_id -> merchants(merchant_id)`, `FK agent_id -> agents(agent_id)`, `UNIQUE (reference_no)`, `UNIQUE (idempotency_key)`, `CHECK (amount > 0)`, `CHECK (fee >= 0)`, type-specific reference CHECK |
| **`merchants`** | `merchant_id` (`UUID`) | `user_id` (`UUID`), `business_name` (`VARCHAR(180)`), `category` (`VARCHAR(80)`), `merchant_code` (`VARCHAR(32)`), `verification_status` (`VARCHAR(25)`), `settlement_model` (`VARCHAR(25)`), `commission_rate_bps` (`INTEGER`), `created_at` (`TIMESTAMPTZ`) | `FK user_id -> users(user_id)`, **`UNIQUE (user_id)`**, `UNIQUE (merchant_code)` |
| **`agents`** | `agent_id` (`UUID`) | `user_id` (`UUID`), `agent_code` (`VARCHAR(32)`), `location` (`VARCHAR(255)`), `verification_status` (`VARCHAR(25)`), `daily_limit` (`BIGINT`), `commission_rate_bps` (`INTEGER`), `created_at` (`TIMESTAMPTZ`) | `FK user_id -> users(user_id)`, **`UNIQUE (user_id)`**, `UNIQUE (agent_code)` |
| **`banks`** | `bank_id` (`UUID`) | `bank_name` (`VARCHAR(150)`), `branch_name` (`VARCHAR(150)`), `bank_code` (`VARCHAR(20)`), `routing_number` (`VARCHAR(30)`), `is_active` (`BOOLEAN`) | `UNIQUE (bank_code, branch_name)` |
| **`bank_accounts`** | `account_id` (`UUID`) | `user_id` (`UUID`), `bank_id` (`UUID`), `account_number` (`VARCHAR(50)`), `account_type` (`VARCHAR(30)` — `SAVINGS`, `CURRENT`, `MFS_LINK`), `account_holder_name` (`VARCHAR(150)`), `is_verified` (`BOOLEAN`), `created_at` (`TIMESTAMPTZ`) | `FK user_id -> users(user_id)`, `FK bank_id -> banks(bank_id)`, **`UNIQUE (bank_id, account_number)`** |

---

## 3. Extended Tables (Section 3 Specifications)

### A. Authentication & Security
1. **`user_credentials`**: `credential_id` (PK), `user_id` (UNIQUE FK -> `users`), `password_hash` (`TEXT`, Argon2id), `pin_hash` (`TEXT`, Argon2id), `failed_login_attempts` (`INT`), `failed_pin_attempts` (`INT`), `locked_until` (`TIMESTAMPTZ NULL`), `pin_updated_at` (`TIMESTAMPTZ`), `mfa_enabled` (`BOOLEAN`), `biometric_public_key` (`TEXT NULL`), `updated_at`.
2. **`otp_verifications`**: `otp_id` (PK), `user_id` (FK -> `users` NULL), `phone_number` (`VARCHAR(20)`), `purpose` (`REGISTER`, `LOGIN_MFA`, `RESET_PASSWORD`, `RESET_PIN`, `CASH_OUT_VERIFY`, `HIGH_VALUE_TXN`), `otp_hash` (`TEXT`), `attempts` (`INT`), `max_attempts` (`INT` default `3`), `expires_at` (`TIMESTAMPTZ`), `consumed_at` (`TIMESTAMPTZ NULL`), `created_at`.
3. **`user_sessions`**: `session_id` (PK), `user_id` (FK -> `users`), `device_id` (FK -> `registered_devices`), `refresh_token_hash` (`TEXT`), `token_family_id` (`UUID`), `ip_address` (`INET`), `user_agent` (`TEXT`), `is_revoked` (`BOOLEAN`), `expires_at` (`TIMESTAMPTZ`), `last_active_at` (`TIMESTAMPTZ`), `created_at`.
4. **`registered_devices`**: `device_id` (PK), `user_id` (FK -> `users`), `device_fingerprint` (`VARCHAR(255)`), `device_name` (`VARCHAR(120)`), `platform` (`ANDROID`, `IOS`, `WEB`), `is_trusted` (`BOOLEAN`), `biometric_enrolled` (`BOOLEAN`), `last_ip` (`INET`), `last_seen_at` (`TIMESTAMPTZ`), `revoked_at` (`TIMESTAMPTZ NULL`), `UNIQUE (user_id, device_fingerprint)`.
5. **`password_resets`**: `reset_id` (PK), `user_id` (FK -> `users`), `reset_token_hash` (`TEXT`), `reset_type` (`PASSWORD`, `PIN`), `expires_at` (`TIMESTAMPTZ`), `used_at` (`TIMESTAMPTZ NULL`), `created_at`.
6. **`security_logs`**: `log_id` (PK), `user_id` (FK -> `users` NULL), `event_type` (`LOGIN_SUCCESS`, `LOGIN_FAILED`, `SUSPICIOUS_LOGIN`, `PIN_LOCKED`, `DEVICE_TRUSTED`, `PASSWORD_CHANGED`, `SESSION_REVOKED`), `severity` (`INFO`, `WARN`, `CRITICAL`), `ip_address` (`INET`), `device_id` (`UUID NULL`), `metadata` (`JSONB`), `created_at`.

### B. KYC & Verification
7. **`kyc_applications`**: `kyc_id` (PK), `user_id` (FK -> `users`), `nid_number` (`VARCHAR(30)`), `full_name_submitted` (`VARCHAR(150)`), `date_of_birth` (`DATE`), `present_address` (`TEXT`), `permanent_address` (`TEXT`), `status` (`SUBMITTED`, `UNDER_REVIEW`, `APPROVED`, `REJECTED`), `reviewed_by` (FK -> `admin_users` NULL), `rejection_reason` (`TEXT NULL`), `submitted_at`, `reviewed_at`.
8. **`kyc_documents`**: `document_id` (PK), `kyc_id` (FK -> `kyc_applications`), `doc_type` (`NID_FRONT`, `NID_BACK`, `SELFIE`, `TRADE_LICENSE`, `TIN_CERT`), `storage_key` (`TEXT`), `sha256_checksum` (`CHAR(64)`), `uploaded_at`.
9. **`kyc_verification_history`**: `history_id` (PK), `kyc_id` (FK -> `kyc_applications`), `previous_status`, `new_status`, `actor_admin_id` (FK -> `admin_users` NULL), `notes` (`TEXT`), `changed_at`.

### C. Double-Entry Financial Accounting Ledger
10. **`ledger_accounts`**: `ledger_account_id` (PK), `account_code` (`VARCHAR(60)` UNIQUE), `account_name` (`VARCHAR(150)`), `account_category` (`ASSET`, `LIABILITY`, `EQUITY`, `REVENUE`, `EXPENSE`), `normal_balance` (`DEBIT`, `CREDIT`), `wallet_id` (FK -> `wallets` NULL UNIQUE), `currency` (`CHAR(3)` default `'BDT'`), `is_system` (`BOOLEAN`), `created_at`.
11. **`journal_entries`**: `journal_entry_id` (PK), `transaction_id` (FK -> `transactions` NULL UNIQUE), `reference_no` (`VARCHAR(50)` UNIQUE), `description` (`TEXT`), `entry_status` (`POSTED`, `REVERSED`), `posted_at` (`TIMESTAMPTZ`), `created_by` (`UUID NULL`).
12. **`journal_lines`**: `journal_line_id` (PK), `journal_entry_id` (FK -> `journal_entries`), `ledger_account_id` (FK -> `ledger_accounts`), `entry_type` (`DEBIT`, `CREDIT`), `amount` (`BIGINT`, `CHECK (amount > 0)`), `currency` (`CHAR(3)`), `created_at` (`TIMESTAMPTZ`). *(Database trigger prevents `UPDATE` or `DELETE` on posted lines.)*
13. **`transaction_status_history`**: `status_history_id` (PK), `transaction_id` (FK -> `transactions`), `from_status` (`VARCHAR(25) NULL`), `to_status` (`VARCHAR(25)`), `reason` (`TEXT`), `changed_by` (`UUID NULL`), `changed_at`.
14. **`wallet_holds`**: `hold_id` (PK), `wallet_id` (FK -> `wallets`), `transaction_id` (FK -> `transactions` NULL), `amount` (`BIGINT`, `CHECK (amount > 0)`), `reason` (`VARCHAR(80)`), `status` (`ACTIVE`, `RELEASED`, `CAPTURED`), `expires_at` (`TIMESTAMPTZ NULL`), `created_at`.

### D. Payments & Recipients
15. **`saved_beneficiaries`**: `beneficiary_id` (PK), `user_id` (FK -> `users`), `beneficiary_type` (`WALLET`, `BANK_ACCOUNT`, `MERCHANT`), `nickname` (`VARCHAR(80)`), `target_phone` (`VARCHAR(20) NULL`), `target_wallet_id` (FK -> `wallets` NULL), `target_bank_account_id` (FK -> `bank_accounts` NULL), `created_at`.
16. **`payment_requests`**: `request_id` (PK), `requester_user_id` (FK -> `users`), `payer_user_id` (FK -> `users`), `amount` (`BIGINT`), `currency` (`CHAR(3)`), `note` (`TEXT`), `status` (`PENDING`, `ACCEPTED`, `REJECTED`, `EXPIRED`, `CANCELLED`), `transaction_id` (FK -> `transactions` NULL), `expires_at` (`TIMESTAMPTZ`), `created_at`, `responded_at`.
17. **`merchant_qr_codes`**: `qr_id` (PK), `merchant_id` (FK -> `merchants` NULL), `user_id` (FK -> `users` NULL), `qr_type` (`MERCHANT_STATIC`, `MERCHANT_DYNAMIC`, `PERSONAL_RECEIVE`, `PAYMENT_REQUEST`), `token_payload_hash` (`CHAR(64)` UNIQUE), `amount` (`BIGINT NULL`), `currency` (`CHAR(3)`), `nonce` (`VARCHAR(64)` UNIQUE), `is_used` (`BOOLEAN` default `false`), `expires_at` (`TIMESTAMPTZ NULL`), `created_at`. *(Never embeds internal `wallet_id`; carries opaque signed `qr_id` + `merchant_code` + HMAC signature.)*
18. **`payment_intents`**: `intent_id` (PK), `merchant_id` (FK -> `merchants`), `payer_user_id` (FK -> `users` NULL), `amount` (`BIGINT`), `currency` (`CHAR(3)`), `order_reference` (`VARCHAR(80)`), `status` (`CREATED`, `AWAITING_PIN`, `PROCESSING`, `SUCCEEDED`, `FAILED`, `EXPIRED`), `transaction_id` (FK -> `transactions` NULL), `expires_at` (`TIMESTAMPTZ`), `created_at`.
19. **`recurring_payments`**: `recurring_id` (PK), `user_id` (FK -> `users`), `biller_id` (FK -> `billers` NULL), `target_wallet_id` (FK -> `wallets` NULL), `amount` (`BIGINT`), `frequency` (`WEEKLY`, `MONTHLY`), `next_run_at` (`TIMESTAMPTZ`), `status` (`ACTIVE`, `PAUSED`, `CANCELLED`), `last_transaction_id` (FK -> `transactions` NULL), `created_at`.

### E. Banking & External Services
20. **`bank_transfers`**: `bank_transfer_id` (PK), `transaction_id` (FK -> `transactions` UNIQUE), `bank_account_id` (FK -> `bank_accounts`), `integration_id` (FK -> `bank_integrations`), `direction` (`INBOUND_ADD_MONEY`, `OUTBOUND_BANK_TRANSFER`), `external_reference` (`VARCHAR(100)`), `provider_status` (`INITIATED`, `SETTLED`, `FAILED`), `is_sandbox_mock` (`BOOLEAN` default `true`), `created_at`, `settled_at`.
21. **`bank_integrations`**: `integration_id` (PK), `bank_id` (FK -> `banks`), `adapter_key` (`VARCHAR(50)` UNIQUE), `mode` (`SANDBOX`, `PRODUCTION`), `supports_inbound` (`BOOLEAN`), `supports_outbound` (`BOOLEAN`), `is_active` (`BOOLEAN`), `config_metadata` (`JSONB` — never stores raw secrets).
22. **`billers`**: `biller_id` (PK), `biller_code` (`VARCHAR(40)` UNIQUE), `biller_name` (`VARCHAR(150)`), `category` (`ELECTRICITY`, `GAS`, `WATER`, `INTERNET`, `EDUCATION`, `TV`, `OTHER`), `supports_bill_fetch` (`BOOLEAN`), `fee_fixed` (`BIGINT`), `fee_bps` (`INTEGER`), `is_active` (`BOOLEAN`).
23. **`bill_payments`**: `bill_payment_id` (PK), `transaction_id` (FK -> `transactions` UNIQUE), `biller_id` (FK -> `billers`), `user_id` (FK -> `users`), `consumer_account_no` (`VARCHAR(80)`), `billing_period` (`VARCHAR(30)`), `bill_amount` (`BIGINT`), `provider_receipt_no` (`VARCHAR(100)`), `status` (`PENDING`, `PAID`, `FAILED`), `created_at`.
24. **`mobile_recharges`**: `recharge_id` (PK), `transaction_id` (FK -> `transactions` UNIQUE), `user_id` (FK -> `users`), `operator_id` (FK -> `mobile_operators`), `package_id` (FK -> `recharge_packages` NULL), `target_phone` (`VARCHAR(20)`), `connection_type` (`PREPAID`, `POSTPAID`), `amount` (`BIGINT`), `provider_txn_id` (`VARCHAR(100)`), `status` (`PENDING`, `COMPLETED`, `FAILED`), `created_at`.

### F. Merchant & Agent Management
25. **`merchant_settlements`**: `settlement_id` (PK), `merchant_id` (FK -> `merchants`), `bank_account_id` (FK -> `bank_accounts`), `gross_amount` (`BIGINT`), `platform_fee` (`BIGINT`), `net_amount` (`BIGINT`), `status` (`PENDING`, `APPROVED`, `PROCESSING`, `SETTLED`, `REJECTED`), `transaction_id` (FK -> `transactions` NULL), `requested_at`, `settled_at`.
26. **`agent_commissions`**: `commission_id` (PK), `agent_id` (FK -> `agents`), `transaction_id` (FK -> `transactions` UNIQUE), `commission_amount` (`BIGINT`), `rate_bps` (`INTEGER`), `status` (`ACCRUED`, `PAID`), `created_at`.
27. **`agent_locations`**: `location_id` (PK), `agent_id` (FK -> `agents`), `division` (`VARCHAR(60)`), `district` (`VARCHAR(60)`), `thana_area` (`VARCHAR(100)`), `address_line` (`TEXT`), `latitude` (`NUMERIC(9,6)`), `longitude` (`NUMERIC(9,6)`), `operating_hours` (`VARCHAR(100)`), `is_active` (`BOOLEAN`).

### G. Platform Management, Governance & Support
28. **`fee_structures`**: `fee_id` (PK), `txn_type` (`VARCHAR(30)`), `tier_name` (`VARCHAR(50)`), `min_amount` (`BIGINT`), `max_amount` (`BIGINT`), `fixed_fee` (`BIGINT`), `percentage_bps` (`INTEGER`), `min_fee` (`BIGINT`), `max_fee` (`BIGINT`), `is_active` (`BOOLEAN`), `effective_from` (`TIMESTAMPTZ`).
29. **`transaction_limits`**: `limit_id` (PK), `kyc_tier` (`VARCHAR(20)`), `txn_type` (`VARCHAR(30)`), `per_txn_min` (`BIGINT`), `per_txn_max` (`BIGINT`), `daily_max_amount` (`BIGINT`), `daily_max_count` (`INTEGER`), `monthly_max_amount` (`BIGINT`), `UNIQUE (kyc_tier, txn_type)`.
30. **`notification_logs`**: `notification_id` (PK), `user_id` (FK -> `users`), `channel` (`IN_APP`, `PUSH`, `SMS`, `EMAIL`), `event_type` (`VARCHAR(50)`), `title` (`VARCHAR(150)`), `body` (`TEXT`), `reference_id` (`UUID NULL`), `is_read` (`BOOLEAN` default `false`), `delivery_status` (`QUEUED`, `SENT`, `FAILED`), `created_at`.
31. **`disputes`**: `dispute_id` (PK), `transaction_id` (FK -> `transactions`), `opened_by_user_id` (FK -> `users`), `reason_code` (`VARCHAR(50)`), `description` (`TEXT`), `status` (`OPEN`, `INVESTIGATING`, `RESOLVED_REFUND`, `RESOLVED_REJECTED`, `CLOSED`), `assigned_admin_id` (FK -> `admin_users` NULL), `resolution_notes` (`TEXT NULL`), `created_at`, `resolved_at`.
32. **`refunds`**: `refund_id` (PK), `original_transaction_id` (FK -> `transactions`), `refund_transaction_id` (FK -> `transactions` NULL), `requested_by_user_id` (FK -> `users`), `approved_by_admin_id` (FK -> `admin_users` NULL), `amount` (`BIGINT`), `reason` (`TEXT`), `status` (`REQUESTED`, `APPROVED`, `COMPLETED`, `REJECTED`), `created_at`, `processed_at`.
33. **`fraud_alerts`**: `alert_id` (PK), `user_id` (FK -> `users`), `transaction_id` (FK -> `transactions` NULL), `rule_code` (`VARCHAR(60)`), `risk_score` (`INTEGER`), `severity` (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`), `details` (`JSONB`), `status` (`OPEN`, `ACKNOWLEDGED`, `ESCALATED`, `DISMISSED`), `reviewed_by` (FK -> `admin_users` NULL), `created_at`.
34. **`audit_logs`**: `audit_id` (PK), `actor_user_id` (`UUID NULL`), `actor_admin_id` (FK -> `admin_users` NULL), `actor_role` (`VARCHAR(40)`), `action` (`VARCHAR(80)`), `entity_type` (`VARCHAR(60)`), `entity_id` (`UUID NULL`), `before_state` (`JSONB NULL`), `after_state` (`JSONB NULL`), `ip_address` (`INET`), `prev_hash` (`CHAR(64)`), `entry_hash` (`CHAR(64)`), `created_at`. *(Hash-chained tamper-evident append-only log.)*
35. **`admin_users`**: `admin_id` (PK), `user_id` (FK -> `users` UNIQUE), `role_id` (FK -> `admin_roles`), `department` (`VARCHAR(80)`), `is_active` (`BOOLEAN`), `created_at`.
36. **`admin_roles`**: `role_id` (PK), `role_name` (`VARCHAR(50)` UNIQUE — `SUPER_ADMIN`, `FINANCE_ADMIN`, `COMPLIANCE_OFFICER`, `SUPPORT_AGENT`), `description` (`TEXT`).
37. **`admin_permissions`**: `permission_id` (PK), `permission_key` (`VARCHAR(80)` UNIQUE), `module` (`VARCHAR(50)`), `description` (`TEXT`).
38. **`system_settings`**: `setting_key` (`VARCHAR(80)` PK), `setting_value` (`JSONB`), `category` (`LOCALIZATION`, `COMPLIANCE`, `SECURITY`, `FEES`, `GENERAL`), `updated_by` (FK -> `admin_users` NULL), `updated_at`.

---

## 4. Identified Missing Supporting Entities (Required for Complete Functionality)

Analysis of Sections 4–16 revealed 14 additional normalized tables required so no feature relies on ad-hoc JSON blobs or unnormalized state:

| # | Table | Purpose & Section Reference |
| :--- | :--- | :--- |
| 1 | **`admin_role_permissions`** | M:N join table `(role_id, permission_id)` linking `admin_roles` to `admin_permissions` (Section 7). |
| 2 | **`merchant_staff`** | `(staff_id, merchant_id, user_id, staff_role, is_active)` supporting Merchant "Staff and access management" (Section 5). |
| 3 | **`saved_bill_accounts`** | `(saved_bill_id, user_id, biller_id, consumer_account_no, nickname)` for customer saved billers (Section 4.K). |
| 4 | **`mobile_operators`** | `(operator_id, code, name, prefix_regex, supports_postpaid, is_active)` for configurable BD telcos (GP, Robi, Banglalink, Teletalk, Airtel) (Section 4.J). |
| 5 | **`recharge_packages`** | `(package_id, operator_id, title_en, title_bn, amount, validity_days, data_mb, voice_minutes, is_active)` for operator recharge bundles (Section 4.J). |
| 6 | **`idempotency_keys`** | `(idempotency_key, user_id, endpoint, request_hash, response_status, response_body, locked_until, created_at)` guaranteeing exactly-once processing (Sections 4.C, 8, 9). |
| 7 | **`user_preferences`** | `(user_id PK/FK, language ['en','bn'], theme ['light','dark'], hide_balance_by_default, biometric_enabled, updated_at)` (Sections 4.O, 10, 11). |
| 8 | **`notification_preferences`** | `(user_id PK/FK, push_enabled, sms_enabled, email_enabled, txn_alerts, security_alerts, promo_alerts)` (Section 4.N/O). |
| 9 | **`support_tickets`** | `(ticket_id, ticket_no, user_id, transaction_id NULL, category, subject, priority, status, assigned_admin_id, created_at, updated_at)` (Section 15). |
| 10 | **`support_ticket_messages`** | `(message_id, ticket_id, sender_type ['USER','SUPPORT_AGENT'], sender_id, message_body, created_at)` (Section 15). |
| 11 | **`faq_articles`** | `(faq_id, category, question_en, question_bn, answer_en, answer_bn, sort_order, is_published)` (Section 15). |
| 12 | **`agent_liquidity_logs`** | `(liquidity_log_id, agent_id, wallet_id, delta_amount, balance_after, reason, reference_txn_id, created_at)` (Section 6). |
| 13 | **`reconciliation_runs`** | `(run_id, run_date, total_wallets_checked, mismatched_wallets, total_ledger_debits, total_ledger_credits, status, report_json, created_by)` (Sections 7, 9). |
| 14 | **`risk_rules`** | `(rule_code PK, name, is_enabled, threshold_value, window_seconds, action ['ALERT','BLOCK','STEP_UP_OTP'], updated_at)` (Section 8). |

---

## 5. Concurrency, Indexing & Integrity Guarantees

1. **Deterministic Ordered Row Locking**: When debiting/crediting wallets in PostgreSQL, rows in `wallets` are always locked via `SELECT * FROM wallets WHERE wallet_id IN ($1, $2) ORDER BY wallet_id ASC FOR UPDATE` to prevent circular lock deadlocks under high concurrency.
2. **Ledger Immutability**: PostgreSQL triggers (`prevent_journal_mutation`) reject `UPDATE` and `DELETE` on `journal_lines` and `audit_logs`. Corrections occur only via compensating reversal `journal_entries`.
3. **Balanced Entry Constraint**: Every `journal_entry_id` commits only after asserting `SUM(CASE WHEN entry_type='DEBIT' THEN amount ELSE 0 END) = SUM(CASE WHEN entry_type='CREDIT' THEN amount ELSE 0 END)` inside the same ACID database transaction.
4. **Key Indexes**:
   - `transactions(sender_wallet_id, txn_time DESC)`
   - `transactions(receiver_wallet_id, txn_time DESC)`
   - `transactions(merchant_id, txn_time DESC)`
   - `transactions(agent_id, txn_time DESC)`
   - `transactions(status, txn_time DESC)`
   - `journal_lines(ledger_account_id, created_at DESC)`
   - `audit_logs(entity_type, entity_id, created_at DESC)`
   - `notification_logs(user_id, is_read, created_at DESC)`
