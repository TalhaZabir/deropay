-- ============================================================================
-- DeroPay Mobile Financial Services (MFS) — Initial PostgreSQL Schema
-- Preserves all 7 foundational ER entities + Section 3 extensions + operational tables.
-- All monetary amounts are stored in BIGINT minor units (paisa for BDT).
-- ============================================================================

-- Note: gen_random_uuid() is built into PostgreSQL 13+ core (no pgcrypto needed).

-- ----------------------------------------------------------------------------
-- 1. CORE FOUNDATIONAL ER ENTITIES (Section 2)
-- ----------------------------------------------------------------------------

CREATE TABLE users (
    user_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    full_name VARCHAR(150) NOT NULL,
    phone_number VARCHAR(20) NOT NULL UNIQUE,
    email VARCHAR(150),
    nid_number VARCHAR(30) UNIQUE,
    date_of_birth DATE,
    registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    status VARCHAR(25) NOT NULL DEFAULT 'PENDING_KYC'
        CHECK (status IN ('PENDING_KYC', 'ACTIVE', 'SUSPENDED', 'LOCKED', 'DEACTIVATED')),
    kyc_tier VARCHAR(20) NOT NULL DEFAULT 'BASIC'
        CHECK (kyc_tier IN ('BASIC', 'STANDARD', 'ENHANCED')),
    profile_image_url TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX ux_users_email_nonnull ON users (LOWER(email)) WHERE email IS NOT NULL;

CREATE TABLE wallets (
    wallet_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
    balance BIGINT NOT NULL DEFAULT 0 CHECK (balance >= 0),
    currency CHAR(3) NOT NULL DEFAULT 'BDT',
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
        CHECK (status IN ('ACTIVE', 'FROZEN', 'CLOSED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_wallets_user_currency UNIQUE (user_id, currency)
);

CREATE TABLE merchants (
    merchant_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES users(user_id) ON DELETE RESTRICT,
    business_name VARCHAR(180) NOT NULL,
    category VARCHAR(80) NOT NULL,
    merchant_code VARCHAR(32) NOT NULL UNIQUE,
    verification_status VARCHAR(25) NOT NULL DEFAULT 'PENDING'
        CHECK (verification_status IN ('PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED')),
    settlement_model VARCHAR(25) NOT NULL DEFAULT 'T_PLUS_1'
        CHECK (settlement_model IN ('INSTANT', 'T_PLUS_1', 'WEEKLY')),
    commission_rate_bps INTEGER NOT NULL DEFAULT 150 CHECK (commission_rate_bps >= 0 AND commission_rate_bps <= 5000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE agents (
    agent_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES users(user_id) ON DELETE RESTRICT,
    agent_code VARCHAR(32) NOT NULL UNIQUE,
    location VARCHAR(255) NOT NULL,
    verification_status VARCHAR(25) NOT NULL DEFAULT 'PENDING'
        CHECK (verification_status IN ('PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED')),
    daily_limit BIGINT NOT NULL DEFAULT 50000000 CHECK (daily_limit > 0), -- 500,000.00 BDT default
    commission_rate_bps INTEGER NOT NULL DEFAULT 40 CHECK (commission_rate_bps >= 0 AND commission_rate_bps <= 2000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE banks (
    bank_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bank_name VARCHAR(150) NOT NULL,
    branch_name VARCHAR(150) NOT NULL,
    bank_code VARCHAR(20) NOT NULL,
    routing_number VARCHAR(30),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_banks_code_branch UNIQUE (bank_code, branch_name)
);

CREATE TABLE bank_accounts (
    account_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
    bank_id UUID NOT NULL REFERENCES banks(bank_id) ON DELETE RESTRICT,
    account_number VARCHAR(50) NOT NULL,
    account_type VARCHAR(30) NOT NULL CHECK (account_type IN ('SAVINGS', 'CURRENT', 'MFS_LINK')),
    account_holder_name VARCHAR(150) NOT NULL,
    is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_bank_accounts_bank_number UNIQUE (bank_id, account_number)
);

CREATE TABLE transactions (
    transaction_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reference_no VARCHAR(40) NOT NULL UNIQUE,
    sender_wallet_id UUID REFERENCES wallets(wallet_id) ON DELETE RESTRICT,
    receiver_wallet_id UUID REFERENCES wallets(wallet_id) ON DELETE RESTRICT,
    merchant_id UUID REFERENCES merchants(merchant_id) ON DELETE RESTRICT,
    agent_id UUID REFERENCES agents(agent_id) ON DELETE RESTRICT,
    amount BIGINT NOT NULL CHECK (amount > 0),
    fee BIGINT NOT NULL DEFAULT 0 CHECK (fee >= 0),
    currency CHAR(3) NOT NULL DEFAULT 'BDT',
    txn_type VARCHAR(30) NOT NULL CHECK (
        txn_type IN (
            'SEND_MONEY', 'CASH_IN', 'CASH_OUT', 'ADD_MONEY', 'BANK_TRANSFER',
            'MERCHANT_PAYMENT', 'MOBILE_RECHARGE', 'BILL_PAYMENT',
            'REQUEST_PAYMENT', 'REFUND', 'REVERSAL', 'SETTLEMENT'
        )
    ),
    status VARCHAR(25) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'PROCESSING', 'SUCCESSFUL', 'FAILED', 'REVERSED', 'REFUNDED')),
    idempotency_key VARCHAR(120) UNIQUE,
    note TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    txn_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_transactions_type_refs CHECK (
        (txn_type IN ('SEND_MONEY', 'REQUEST_PAYMENT') AND sender_wallet_id IS NOT NULL AND receiver_wallet_id IS NOT NULL AND sender_wallet_id <> receiver_wallet_id) OR
        (txn_type = 'CASH_IN' AND sender_wallet_id IS NOT NULL AND receiver_wallet_id IS NOT NULL AND agent_id IS NOT NULL) OR
        (txn_type = 'CASH_OUT' AND sender_wallet_id IS NOT NULL AND receiver_wallet_id IS NOT NULL AND agent_id IS NOT NULL) OR
        (txn_type = 'MERCHANT_PAYMENT' AND sender_wallet_id IS NOT NULL AND receiver_wallet_id IS NOT NULL AND merchant_id IS NOT NULL) OR
        (txn_type = 'ADD_MONEY' AND receiver_wallet_id IS NOT NULL) OR
        (txn_type IN ('BANK_TRANSFER', 'MOBILE_RECHARGE', 'BILL_PAYMENT', 'SETTLEMENT') AND sender_wallet_id IS NOT NULL) OR
        (txn_type IN ('REFUND', 'REVERSAL') AND (sender_wallet_id IS NOT NULL OR receiver_wallet_id IS NOT NULL))
    )
);

-- ----------------------------------------------------------------------------
-- 2. AUTHENTICATION, SESSIONS, DEVICES & SECURITY
-- ----------------------------------------------------------------------------

CREATE TABLE registered_devices (
    device_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    device_fingerprint VARCHAR(255) NOT NULL,
    device_name VARCHAR(120) NOT NULL,
    platform VARCHAR(20) NOT NULL CHECK (platform IN ('ANDROID', 'IOS', 'WEB')),
    is_trusted BOOLEAN NOT NULL DEFAULT FALSE,
    biometric_enrolled BOOLEAN NOT NULL DEFAULT FALSE,
    last_ip INET,
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_user_device_fp UNIQUE (user_id, device_fingerprint)
);

CREATE TABLE user_credentials (
    credential_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES users(user_id) ON DELETE CASCADE,
    password_hash TEXT NOT NULL,
    pin_hash TEXT,
    failed_login_attempts INTEGER NOT NULL DEFAULT 0,
    failed_pin_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TIMESTAMPTZ,
    pin_updated_at TIMESTAMPTZ,
    mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    biometric_public_key TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE otp_verifications (
    otp_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(user_id) ON DELETE CASCADE,
    phone_number VARCHAR(20) NOT NULL,
    purpose VARCHAR(30) NOT NULL CHECK (
        purpose IN ('REGISTER', 'LOGIN_MFA', 'RESET_PASSWORD', 'RESET_PIN', 'CASH_OUT_VERIFY', 'HIGH_VALUE_TXN')
    ),
    otp_hash TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE user_sessions (
    session_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    device_id UUID REFERENCES registered_devices(device_id) ON DELETE SET NULL,
    refresh_token_hash TEXT NOT NULL,
    token_family_id UUID NOT NULL,
    ip_address INET,
    user_agent TEXT,
    is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at TIMESTAMPTZ NOT NULL,
    last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE password_resets (
    reset_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    reset_token_hash TEXT NOT NULL,
    reset_type VARCHAR(20) NOT NULL CHECK (reset_type IN ('PASSWORD', 'PIN')),
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE security_logs (
    log_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(user_id) ON DELETE SET NULL,
    event_type VARCHAR(50) NOT NULL,
    severity VARCHAR(20) NOT NULL DEFAULT 'INFO' CHECK (severity IN ('INFO', 'WARN', 'CRITICAL')),
    ip_address INET,
    device_id UUID REFERENCES registered_devices(device_id) ON DELETE SET NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 3. ADMIN RBAC & GOVERNANCE (Defined early so FK references work cleanly)
-- ----------------------------------------------------------------------------

CREATE TABLE admin_roles (
    role_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    role_name VARCHAR(50) NOT NULL UNIQUE,
    description TEXT
);

CREATE TABLE admin_permissions (
    permission_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    permission_key VARCHAR(80) NOT NULL UNIQUE,
    module VARCHAR(50) NOT NULL,
    description TEXT
);

CREATE TABLE admin_role_permissions (
    role_id UUID NOT NULL REFERENCES admin_roles(role_id) ON DELETE CASCADE,
    permission_id UUID NOT NULL REFERENCES admin_permissions(permission_id) ON DELETE CASCADE,
    PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE admin_users (
    admin_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES users(user_id) ON DELETE RESTRICT,
    role_id UUID NOT NULL REFERENCES admin_roles(role_id) ON DELETE RESTRICT,
    department VARCHAR(80),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 4. KYC & VERIFICATION
-- ----------------------------------------------------------------------------

CREATE TABLE kyc_applications (
    kyc_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    nid_number VARCHAR(30) NOT NULL,
    full_name_submitted VARCHAR(150) NOT NULL,
    date_of_birth DATE NOT NULL,
    present_address TEXT NOT NULL,
    permanent_address TEXT NOT NULL,
    status VARCHAR(25) NOT NULL DEFAULT 'SUBMITTED'
        CHECK (status IN ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED')),
    reviewed_by UUID REFERENCES admin_users(admin_id) ON DELETE SET NULL,
    rejection_reason TEXT,
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_at TIMESTAMPTZ
);

CREATE TABLE kyc_documents (
    document_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kyc_id UUID NOT NULL REFERENCES kyc_applications(kyc_id) ON DELETE CASCADE,
    doc_type VARCHAR(30) NOT NULL CHECK (doc_type IN ('NID_FRONT', 'NID_BACK', 'SELFIE', 'TRADE_LICENSE', 'TIN_CERT')),
    storage_key TEXT NOT NULL,
    sha256_checksum CHAR(64) NOT NULL,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE kyc_verification_history (
    history_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kyc_id UUID NOT NULL REFERENCES kyc_applications(kyc_id) ON DELETE CASCADE,
    previous_status VARCHAR(25),
    new_status VARCHAR(25) NOT NULL,
    actor_admin_id UUID REFERENCES admin_users(admin_id) ON DELETE SET NULL,
    notes TEXT,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 5. DOUBLE-ENTRY FINANCIAL ACCOUNTING LEDGER
-- ----------------------------------------------------------------------------

CREATE TABLE ledger_accounts (
    ledger_account_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_code VARCHAR(80) NOT NULL UNIQUE,
    account_name VARCHAR(150) NOT NULL,
    account_category VARCHAR(20) NOT NULL CHECK (account_category IN ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE')),
    normal_balance VARCHAR(10) NOT NULL CHECK (normal_balance IN ('DEBIT', 'CREDIT')),
    wallet_id UUID UNIQUE REFERENCES wallets(wallet_id) ON DELETE RESTRICT,
    currency CHAR(3) NOT NULL DEFAULT 'BDT',
    is_system BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE journal_entries (
    journal_entry_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id UUID UNIQUE REFERENCES transactions(transaction_id) ON DELETE RESTRICT,
    reference_no VARCHAR(50) NOT NULL UNIQUE,
    description TEXT NOT NULL,
    entry_status VARCHAR(20) NOT NULL DEFAULT 'POSTED' CHECK (entry_status IN ('POSTED', 'REVERSED')),
    posted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by UUID
);

CREATE TABLE journal_lines (
    journal_line_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    journal_entry_id UUID NOT NULL REFERENCES journal_entries(journal_entry_id) ON DELETE RESTRICT,
    ledger_account_id UUID NOT NULL REFERENCES ledger_accounts(ledger_account_id) ON DELETE RESTRICT,
    entry_type VARCHAR(10) NOT NULL CHECK (entry_type IN ('DEBIT', 'CREDIT')),
    amount BIGINT NOT NULL CHECK (amount > 0),
    currency CHAR(3) NOT NULL DEFAULT 'BDT',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE transaction_status_history (
    status_history_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id UUID NOT NULL REFERENCES transactions(transaction_id) ON DELETE CASCADE,
    from_status VARCHAR(25),
    to_status VARCHAR(25) NOT NULL,
    reason TEXT,
    changed_by UUID,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE wallet_holds (
    hold_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    wallet_id UUID NOT NULL REFERENCES wallets(wallet_id) ON DELETE RESTRICT,
    transaction_id UUID REFERENCES transactions(transaction_id) ON DELETE SET NULL,
    amount BIGINT NOT NULL CHECK (amount > 0),
    reason VARCHAR(100) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'RELEASED', 'CAPTURED')),
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 6. PAYMENTS, QR, RECIPIENTS & BANKING / BILLERS / TELCOS
-- ----------------------------------------------------------------------------

CREATE TABLE saved_beneficiaries (
    beneficiary_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    beneficiary_type VARCHAR(20) NOT NULL CHECK (beneficiary_type IN ('WALLET', 'BANK_ACCOUNT', 'MERCHANT')),
    nickname VARCHAR(80) NOT NULL,
    target_phone VARCHAR(20),
    target_wallet_id UUID REFERENCES wallets(wallet_id) ON DELETE SET NULL,
    target_bank_account_id UUID REFERENCES bank_accounts(account_id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE payment_requests (
    request_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    requester_user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    payer_user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    amount BIGINT NOT NULL CHECK (amount > 0),
    currency CHAR(3) NOT NULL DEFAULT 'BDT',
    note TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CANCELLED')),
    transaction_id UUID REFERENCES transactions(transaction_id) ON DELETE SET NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    responded_at TIMESTAMPTZ
);

CREATE TABLE merchant_qr_codes (
    qr_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    merchant_id UUID REFERENCES merchants(merchant_id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(user_id) ON DELETE CASCADE,
    qr_type VARCHAR(30) NOT NULL CHECK (
        qr_type IN ('MERCHANT_STATIC', 'MERCHANT_DYNAMIC', 'PERSONAL_RECEIVE', 'PAYMENT_REQUEST')
    ),
    token_payload_hash CHAR(64) NOT NULL UNIQUE,
    amount BIGINT CHECK (amount IS NULL OR amount > 0),
    currency CHAR(3) NOT NULL DEFAULT 'BDT',
    nonce VARCHAR(64) NOT NULL UNIQUE,
    is_used BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE payment_intents (
    intent_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    merchant_id UUID NOT NULL REFERENCES merchants(merchant_id) ON DELETE RESTRICT,
    payer_user_id UUID REFERENCES users(user_id) ON DELETE SET NULL,
    amount BIGINT NOT NULL CHECK (amount > 0),
    currency CHAR(3) NOT NULL DEFAULT 'BDT',
    order_reference VARCHAR(80) NOT NULL,
    status VARCHAR(25) NOT NULL DEFAULT 'CREATED'
        CHECK (status IN ('CREATED', 'AWAITING_PIN', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'EXPIRED')),
    transaction_id UUID REFERENCES transactions(transaction_id) ON DELETE SET NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE billers (
    biller_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    biller_code VARCHAR(40) NOT NULL UNIQUE,
    biller_name VARCHAR(150) NOT NULL,
    category VARCHAR(30) NOT NULL CHECK (
        category IN ('ELECTRICITY', 'GAS', 'WATER', 'INTERNET', 'EDUCATION', 'TV', 'OTHER')
    ),
    supports_bill_fetch BOOLEAN NOT NULL DEFAULT FALSE,
    fee_fixed BIGINT NOT NULL DEFAULT 0 CHECK (fee_fixed >= 0),
    fee_bps INTEGER NOT NULL DEFAULT 0 CHECK (fee_bps >= 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE recurring_payments (
    recurring_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    biller_id UUID REFERENCES billers(biller_id) ON DELETE CASCADE,
    consumer_account_no VARCHAR(80),
    target_wallet_id UUID REFERENCES wallets(wallet_id) ON DELETE CASCADE,
    amount BIGINT NOT NULL CHECK (amount > 0),
    frequency VARCHAR(20) NOT NULL CHECK (frequency IN ('WEEKLY', 'MONTHLY')),
    next_run_at TIMESTAMPTZ NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAUSED', 'CANCELLED')),
    last_transaction_id UUID REFERENCES transactions(transaction_id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE bank_integrations (
    integration_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bank_id UUID NOT NULL REFERENCES banks(bank_id) ON DELETE RESTRICT,
    adapter_key VARCHAR(50) NOT NULL UNIQUE,
    mode VARCHAR(20) NOT NULL DEFAULT 'SANDBOX' CHECK (mode IN ('SANDBOX', 'PRODUCTION')),
    supports_inbound BOOLEAN NOT NULL DEFAULT TRUE,
    supports_outbound BOOLEAN NOT NULL DEFAULT TRUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    config_metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE bank_transfers (
    bank_transfer_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id UUID NOT NULL UNIQUE REFERENCES transactions(transaction_id) ON DELETE RESTRICT,
    bank_account_id UUID NOT NULL REFERENCES bank_accounts(account_id) ON DELETE RESTRICT,
    integration_id UUID NOT NULL REFERENCES bank_integrations(integration_id) ON DELETE RESTRICT,
    direction VARCHAR(30) NOT NULL CHECK (direction IN ('INBOUND_ADD_MONEY', 'OUTBOUND_BANK_TRANSFER')),
    external_reference VARCHAR(100) NOT NULL,
    provider_status VARCHAR(25) NOT NULL DEFAULT 'INITIATED' CHECK (provider_status IN ('INITIATED', 'SETTLED', 'FAILED')),
    is_sandbox_mock BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    settled_at TIMESTAMPTZ
);

CREATE TABLE bill_payments (
    bill_payment_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id UUID NOT NULL UNIQUE REFERENCES transactions(transaction_id) ON DELETE RESTRICT,
    biller_id UUID NOT NULL REFERENCES billers(biller_id) ON DELETE RESTRICT,
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
    consumer_account_no VARCHAR(80) NOT NULL,
    billing_period VARCHAR(30),
    bill_amount BIGINT NOT NULL CHECK (bill_amount > 0),
    provider_receipt_no VARCHAR(100),
    status VARCHAR(20) NOT NULL DEFAULT 'PAID' CHECK (status IN ('PENDING', 'PAID', 'FAILED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE saved_bill_accounts (
    saved_bill_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    biller_id UUID NOT NULL REFERENCES billers(biller_id) ON DELETE CASCADE,
    consumer_account_no VARCHAR(80) NOT NULL,
    nickname VARCHAR(80),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_saved_bill UNIQUE (user_id, biller_id, consumer_account_no)
);

CREATE TABLE mobile_operators (
    operator_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(20) NOT NULL UNIQUE,
    name VARCHAR(80) NOT NULL,
    prefix_regex VARCHAR(80) NOT NULL,
    supports_postpaid BOOLEAN NOT NULL DEFAULT TRUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE recharge_packages (
    package_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    operator_id UUID NOT NULL REFERENCES mobile_operators(operator_id) ON DELETE CASCADE,
    title_en VARCHAR(120) NOT NULL,
    title_bn VARCHAR(120) NOT NULL,
    amount BIGINT NOT NULL CHECK (amount > 0),
    validity_days INTEGER NOT NULL DEFAULT 30,
    data_mb INTEGER NOT NULL DEFAULT 0,
    voice_minutes INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE mobile_recharges (
    recharge_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id UUID NOT NULL UNIQUE REFERENCES transactions(transaction_id) ON DELETE RESTRICT,
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
    operator_id UUID NOT NULL REFERENCES mobile_operators(operator_id) ON DELETE RESTRICT,
    package_id UUID REFERENCES recharge_packages(package_id) ON DELETE SET NULL,
    target_phone VARCHAR(20) NOT NULL,
    connection_type VARCHAR(15) NOT NULL CHECK (connection_type IN ('PREPAID', 'POSTPAID')),
    amount BIGINT NOT NULL CHECK (amount > 0),
    provider_txn_id VARCHAR(100),
    status VARCHAR(20) NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('PENDING', 'COMPLETED', 'FAILED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 7. MERCHANT & AGENT OPERATIONS
-- ----------------------------------------------------------------------------

CREATE TABLE merchant_staff (
    staff_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    merchant_id UUID NOT NULL REFERENCES merchants(merchant_id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    staff_role VARCHAR(30) NOT NULL CHECK (staff_role IN ('MANAGER', 'CASHIER', 'VIEWER')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_merchant_staff UNIQUE (merchant_id, user_id)
);

CREATE TABLE merchant_settlements (
    settlement_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    merchant_id UUID NOT NULL REFERENCES merchants(merchant_id) ON DELETE RESTRICT,
    bank_account_id UUID NOT NULL REFERENCES bank_accounts(account_id) ON DELETE RESTRICT,
    gross_amount BIGINT NOT NULL CHECK (gross_amount > 0),
    platform_fee BIGINT NOT NULL DEFAULT 0 CHECK (platform_fee >= 0),
    net_amount BIGINT NOT NULL CHECK (net_amount > 0),
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'APPROVED', 'PROCESSING', 'SETTLED', 'REJECTED')),
    transaction_id UUID REFERENCES transactions(transaction_id) ON DELETE SET NULL,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    settled_at TIMESTAMPTZ
);

CREATE TABLE agent_commissions (
    commission_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID NOT NULL REFERENCES agents(agent_id) ON DELETE RESTRICT,
    transaction_id UUID NOT NULL UNIQUE REFERENCES transactions(transaction_id) ON DELETE RESTRICT,
    commission_amount BIGINT NOT NULL CHECK (commission_amount >= 0),
    rate_bps INTEGER NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PAID' CHECK (status IN ('ACCRUED', 'PAID')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE agent_locations (
    location_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
    division VARCHAR(60) NOT NULL,
    district VARCHAR(60) NOT NULL,
    thana_area VARCHAR(100) NOT NULL,
    address_line TEXT NOT NULL,
    latitude NUMERIC(9, 6),
    longitude NUMERIC(9, 6),
    operating_hours VARCHAR(100) DEFAULT '09:00 - 21:00',
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE agent_liquidity_logs (
    liquidity_log_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
    wallet_id UUID NOT NULL REFERENCES wallets(wallet_id) ON DELETE CASCADE,
    delta_amount BIGINT NOT NULL,
    balance_after BIGINT NOT NULL,
    reason VARCHAR(80) NOT NULL,
    reference_txn_id UUID REFERENCES transactions(transaction_id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 8. PLATFORM RULES, NOTIFICATIONS, DISPUTES, FRAUD, AUDIT & SUPPORT
-- ----------------------------------------------------------------------------

CREATE TABLE fee_structures (
    fee_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    txn_type VARCHAR(30) NOT NULL,
    tier_name VARCHAR(50) NOT NULL DEFAULT 'DEFAULT',
    min_amount BIGINT NOT NULL DEFAULT 0,
    max_amount BIGINT NOT NULL DEFAULT 999999999,
    fixed_fee BIGINT NOT NULL DEFAULT 0 CHECK (fixed_fee >= 0),
    percentage_bps INTEGER NOT NULL DEFAULT 0 CHECK (percentage_bps >= 0),
    min_fee BIGINT NOT NULL DEFAULT 0 CHECK (min_fee >= 0),
    max_fee BIGINT NOT NULL DEFAULT 0 CHECK (max_fee >= 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE transaction_limits (
    limit_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kyc_tier VARCHAR(20) NOT NULL CHECK (kyc_tier IN ('BASIC', 'STANDARD', 'ENHANCED')),
    txn_type VARCHAR(30) NOT NULL,
    per_txn_min BIGINT NOT NULL DEFAULT 1000,         -- 10.00 BDT
    per_txn_max BIGINT NOT NULL DEFAULT 2500000,      -- 25,000.00 BDT
    daily_max_amount BIGINT NOT NULL DEFAULT 5000000, -- 50,000.00 BDT
    daily_max_count INTEGER NOT NULL DEFAULT 25,
    monthly_max_amount BIGINT NOT NULL DEFAULT 30000000,
    CONSTRAINT uq_limit_tier_type UNIQUE (kyc_tier, txn_type)
);

CREATE TABLE risk_rules (
    rule_code VARCHAR(60) PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    description TEXT,
    is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    threshold_value BIGINT NOT NULL,
    window_seconds INTEGER NOT NULL DEFAULT 3600,
    action VARCHAR(20) NOT NULL DEFAULT 'ALERT' CHECK (action IN ('ALERT', 'BLOCK', 'STEP_UP_OTP')),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE notification_logs (
    notification_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    channel VARCHAR(15) NOT NULL DEFAULT 'IN_APP' CHECK (channel IN ('IN_APP', 'PUSH', 'SMS', 'EMAIL')),
    event_type VARCHAR(50) NOT NULL,
    title VARCHAR(150) NOT NULL,
    body TEXT NOT NULL,
    reference_id UUID,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    delivery_status VARCHAR(20) NOT NULL DEFAULT 'SENT' CHECK (delivery_status IN ('QUEUED', 'SENT', 'FAILED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE user_preferences (
    user_id UUID PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
    language VARCHAR(5) NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'bn')),
    theme VARCHAR(10) NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark')),
    hide_balance_by_default BOOLEAN NOT NULL DEFAULT FALSE,
    biometric_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE notification_preferences (
    user_id UUID PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
    push_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    sms_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    email_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    txn_alerts BOOLEAN NOT NULL DEFAULT TRUE,
    security_alerts BOOLEAN NOT NULL DEFAULT TRUE,
    promo_alerts BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE disputes (
    dispute_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id UUID NOT NULL REFERENCES transactions(transaction_id) ON DELETE RESTRICT,
    opened_by_user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
    reason_code VARCHAR(50) NOT NULL,
    description TEXT NOT NULL,
    status VARCHAR(25) NOT NULL DEFAULT 'OPEN'
        CHECK (status IN ('OPEN', 'INVESTIGATING', 'RESOLVED_REFUND', 'RESOLVED_REJECTED', 'CLOSED')),
    assigned_admin_id UUID REFERENCES admin_users(admin_id) ON DELETE SET NULL,
    resolution_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ
);

CREATE TABLE refunds (
    refund_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    original_transaction_id UUID NOT NULL REFERENCES transactions(transaction_id) ON DELETE RESTRICT,
    refund_transaction_id UUID REFERENCES transactions(transaction_id) ON DELETE SET NULL,
    requested_by_user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
    approved_by_admin_id UUID REFERENCES admin_users(admin_id) ON DELETE SET NULL,
    amount BIGINT NOT NULL CHECK (amount > 0),
    reason TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'REQUESTED'
        CHECK (status IN ('REQUESTED', 'APPROVED', 'COMPLETED', 'REJECTED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    processed_at TIMESTAMPTZ
);

CREATE TABLE fraud_alerts (
    alert_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    transaction_id UUID REFERENCES transactions(transaction_id) ON DELETE SET NULL,
    rule_code VARCHAR(60) NOT NULL,
    risk_score INTEGER NOT NULL CHECK (risk_score >= 0 AND risk_score <= 100),
    severity VARCHAR(15) NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'ACKNOWLEDGED', 'ESCALATED', 'DISMISSED')),
    reviewed_by UUID REFERENCES admin_users(admin_id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_logs (
    audit_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_user_id UUID,
    actor_admin_id UUID REFERENCES admin_users(admin_id) ON DELETE SET NULL,
    actor_role VARCHAR(40) NOT NULL,
    action VARCHAR(80) NOT NULL,
    entity_type VARCHAR(60) NOT NULL,
    entity_id UUID,
    before_state JSONB,
    after_state JSONB,
    ip_address INET,
    prev_hash CHAR(64) NOT NULL,
    entry_hash CHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE system_settings (
    setting_key VARCHAR(80) PRIMARY KEY,
    setting_value JSONB NOT NULL,
    category VARCHAR(30) NOT NULL DEFAULT 'GENERAL',
    updated_by UUID REFERENCES admin_users(admin_id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE idempotency_keys (
    idempotency_key VARCHAR(120) PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    endpoint VARCHAR(150) NOT NULL,
    request_hash CHAR(64) NOT NULL,
    response_status INTEGER,
    response_body JSONB,
    locked_until TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE support_tickets (
    ticket_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_no VARCHAR(30) NOT NULL UNIQUE,
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    transaction_id UUID REFERENCES transactions(transaction_id) ON DELETE SET NULL,
    category VARCHAR(40) NOT NULL,
    subject VARCHAR(180) NOT NULL,
    priority VARCHAR(15) NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'WAITING_USER', 'RESOLVED', 'CLOSED')),
    assigned_admin_id UUID REFERENCES admin_users(admin_id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE support_ticket_messages (
    message_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES support_tickets(ticket_id) ON DELETE CASCADE,
    sender_type VARCHAR(20) NOT NULL CHECK (sender_type IN ('USER', 'SUPPORT_AGENT')),
    sender_id UUID NOT NULL,
    message_body TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE faq_articles (
    faq_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category VARCHAR(50) NOT NULL,
    question_en TEXT NOT NULL,
    question_bn TEXT NOT NULL,
    answer_en TEXT NOT NULL,
    answer_bn TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_published BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE reconciliation_runs (
    run_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    run_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    total_wallets_checked INTEGER NOT NULL,
    mismatched_wallets INTEGER NOT NULL,
    total_ledger_debits BIGINT NOT NULL,
    total_ledger_credits BIGINT NOT NULL,
    status VARCHAR(20) NOT NULL CHECK (status IN ('BALANCED', 'MISMATCH_FOUND')),
    report_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_by UUID REFERENCES admin_users(admin_id) ON DELETE SET NULL
);

-- ----------------------------------------------------------------------------
-- 9. IMMUTABILITY TRIGGERS & PERFORMANCE INDEXES
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION prevent_immutable_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Table % is append-only and cannot be modified or deleted', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_journal_lines_immutable
    BEFORE UPDATE OR DELETE ON journal_lines
    FOR EACH ROW EXECUTE FUNCTION prevent_immutable_mutation();

CREATE TRIGGER trg_audit_logs_immutable
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION prevent_immutable_mutation();

CREATE INDEX idx_wallets_user ON wallets(user_id);
CREATE INDEX idx_transactions_sender_time ON transactions(sender_wallet_id, txn_time DESC);
CREATE INDEX idx_transactions_receiver_time ON transactions(receiver_wallet_id, txn_time DESC);
CREATE INDEX idx_transactions_merchant_time ON transactions(merchant_id, txn_time DESC);
CREATE INDEX idx_transactions_agent_time ON transactions(agent_id, txn_time DESC);
CREATE INDEX idx_transactions_status_time ON transactions(status, txn_time DESC);
CREATE INDEX idx_journal_lines_account_time ON journal_lines(ledger_account_id, created_at DESC);
CREATE INDEX idx_journal_lines_entry ON journal_lines(journal_entry_id);
CREATE INDEX idx_notifications_user_unread ON notification_logs(user_id, is_read, created_at DESC);
CREATE INDEX idx_audit_logs_entity ON audit_logs(entity_type, entity_id, created_at DESC);
CREATE INDEX idx_otp_phone_purpose ON otp_verifications(phone_number, purpose, created_at DESC);
CREATE INDEX idx_sessions_user ON user_sessions(user_id, is_revoked);
CREATE INDEX idx_fraud_alerts_status ON fraud_alerts(status, severity, created_at DESC);
