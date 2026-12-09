-- ============================================================================
-- DeroPay Reference Configuration Seed (Safe Non-PII Platform Data)
-- ============================================================================

-- 1. System Double-Entry Chart of Accounts
INSERT INTO ledger_accounts (account_code, account_name, account_category, normal_balance, currency, is_system)
VALUES
    ('SYS:TREASURY_POOL', 'DeroPay E-Money Treasury Pool', 'ASSET', 'DEBIT', 'BDT', TRUE),
    ('SYS:BANK_CLEARING', 'External Bank Clearing Bridge', 'ASSET', 'DEBIT', 'BDT', TRUE),
    ('SYS:TELCO_CLEARING', 'Telecom Recharge Aggregator Clearing', 'LIABILITY', 'CREDIT', 'BDT', TRUE),
    ('SYS:BILLER_CLEARING', 'Utility Biller Settlement Clearing', 'LIABILITY', 'CREDIT', 'BDT', TRUE),
    ('SYS:FEE_REVENUE', 'Platform Transaction Fee Revenue', 'REVENUE', 'CREDIT', 'BDT', TRUE),
    ('SYS:AGENT_COMM_EXPENSE', 'Agent Cash-In/Out Commission Expense', 'EXPENSE', 'DEBIT', 'BDT', TRUE)
ON CONFLICT (account_code) DO NOTHING;

-- 2. Admin Roles & Permissions
INSERT INTO admin_roles (role_name, description) VALUES
    ('SUPER_ADMIN', 'Full platform governance, RBAC, settings, and oversight'),
    ('FINANCE_ADMIN', 'Fees, limits, settlements, refunds, and ledger reconciliation'),
    ('COMPLIANCE_OFFICER', 'KYC verification, fraud alerts, account freezes, and AML review'),
    ('SUPPORT_AGENT', 'Customer support tickets, FAQs, and dispute triage')
ON CONFLICT (role_name) DO NOTHING;

INSERT INTO admin_permissions (permission_key, module, description) VALUES
    ('users.read', 'USERS', 'View user profiles and wallets'),
    ('users.manage', 'USERS', 'Suspend/reactivate users and freeze/unfreeze wallets'),
    ('kyc.review', 'KYC', 'Approve or reject KYC applications'),
    ('merchants.manage', 'MERCHANTS', 'Approve, suspend, and settle merchants'),
    ('agents.manage', 'AGENTS', 'Approve, suspend, and configure agents'),
    ('transactions.read', 'TRANSACTIONS', 'Search and inspect all transactions'),
    ('transactions.refund', 'TRANSACTIONS', 'Process refunds and reversals'),
    ('finance.configure', 'FINANCE', 'Manage fee structures, limits, and reconciliation'),
    ('fraud.manage', 'FRAUD', 'Review fraud alerts and configure risk rules'),
    ('support.manage', 'SUPPORT', 'Respond to tickets and manage FAQs'),
    ('system.manage', 'SYSTEM', 'Manage admin users, roles, billers, and settings')
ON CONFLICT (permission_key) DO NOTHING;

INSERT INTO admin_role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM admin_roles r CROSS JOIN admin_permissions p
WHERE r.role_name = 'SUPER_ADMIN'
ON CONFLICT DO NOTHING;

INSERT INTO admin_role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM admin_roles r JOIN admin_permissions p
  ON p.permission_key IN ('users.read','merchants.manage','agents.manage','transactions.read','transactions.refund','finance.configure')
WHERE r.role_name = 'FINANCE_ADMIN'
ON CONFLICT DO NOTHING;

INSERT INTO admin_role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM admin_roles r JOIN admin_permissions p
  ON p.permission_key IN ('users.read','users.manage','kyc.review','transactions.read','fraud.manage')
WHERE r.role_name = 'COMPLIANCE_OFFICER'
ON CONFLICT DO NOTHING;

INSERT INTO admin_role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM admin_roles r JOIN admin_permissions p
  ON p.permission_key IN ('users.read','transactions.read','support.manage')
WHERE r.role_name = 'SUPPORT_AGENT'
ON CONFLICT DO NOTHING;

-- 3. Bangladesh Banks & Sandbox Bank Integrations
INSERT INTO banks (bank_name, branch_name, bank_code, routing_number) VALUES
    ('Dutch-Bangla Bank PLC', 'Motijheel Main Branch', 'DBBL', '090270016'),
    ('BRAC Bank PLC', 'Gulshan Avenue Branch', 'BRAC', '060261729'),
    ('Eastern Bank PLC', 'Dhanmondi Branch', 'EBL', '095261180'),
    ('City Bank PLC', 'Karwan Bazar Branch', 'CITY', '225262538'),
    ('Islami Bank Bangladesh PLC', 'Uttara Branch', 'IBBL', '125264635')
ON CONFLICT (bank_code, branch_name) DO NOTHING;

INSERT INTO bank_integrations (bank_id, adapter_key, mode, supports_inbound, supports_outbound, config_metadata)
SELECT bank_id, LOWER(bank_code) || '_sandbox_adapter', 'SANDBOX', TRUE, TRUE, '{"provider":"DeroPay Bank Sandbox","settlementRail":"NPSB_MOCK"}'::jsonb
FROM banks
ON CONFLICT (adapter_key) DO NOTHING;

-- 4. Mobile Operators & Recharge Packages (BDT in paisa)
INSERT INTO mobile_operators (code, name, prefix_regex, supports_postpaid) VALUES
    ('GP', 'Grameenphone', '^\+8801[37]\d{8}$', TRUE),
    ('ROBI', 'Robi Axiata', '^\+88018\d{8}$', TRUE),
    ('BL', 'Banglalink', '^\+8801[49]\d{8}$', TRUE),
    ('AIRTEL', 'Airtel Bangladesh', '^\+88016\d{8}$', TRUE),
    ('TT', 'Teletalk', '^\+88015\d{8}$', TRUE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO recharge_packages (operator_id, title_en, title_bn, amount, validity_days, data_mb, voice_minutes)
SELECT operator_id, '5 GB + 100 Min (7 Days)', '৫ জিবি + ১০০ মিনিট (৭ দিন)', 14900, 7, 5120, 100 FROM mobile_operators WHERE code = 'GP'
UNION ALL
SELECT operator_id, '15 GB Monthly Pack', '১৫ জিবি মাসিক প্যাক', 39900, 30, 15360, 0 FROM mobile_operators WHERE code = 'GP'
UNION ALL
SELECT operator_id, '10 GB + 200 Min Combo', '১০ জিবি + ২০০ মিনিট কম্বো', 29800, 30, 10240, 200 FROM mobile_operators WHERE code = 'ROBI'
UNION ALL
SELECT operator_id, '3 GB Weekend Pack', '৩ জিবি উইকেন্ড প্যাক', 9900, 7, 3072, 0 FROM mobile_operators WHERE code = 'BL'
UNION ALL
SELECT operator_id, '250 Minutes Talktime', '২৫০ মিনিট টকটাইম', 16900, 30, 0, 250 FROM mobile_operators WHERE code = 'AIRTEL'
UNION ALL
SELECT operator_id, '10 GB Youth Pack', '১০ জিবি ইয়ুথ প্যাক', 19900, 30, 10240, 50 FROM mobile_operators WHERE code = 'TT';

-- 5. Utility Billers across all categories
INSERT INTO billers (biller_code, biller_name, category, supports_bill_fetch, fee_fixed, fee_bps) VALUES
    ('DESCO', 'DESCO Postpaid & Prepaid Electricity', 'ELECTRICITY', TRUE, 500, 0),
    ('DPDC', 'DPDC Dhaka Power Distribution', 'ELECTRICITY', TRUE, 500, 0),
    ('TITAS', 'Titas Gas Transmission & Distribution', 'GAS', TRUE, 1000, 0),
    ('DWASA', 'Dhaka WASA Water Supply', 'WATER', TRUE, 500, 0),
    ('LINK3', 'Link3 Fiber Broadband', 'INTERNET', FALSE, 0, 0),
    ('DU_FEES', 'University of Dhaka Student Fees', 'EDUCATION', TRUE, 1500, 0),
    ('AKASH_DTH', 'Akash Digital TV Subscription', 'TV', FALSE, 0, 0),
    ('CITY_CORP_TAX', 'Dhaka North City Holding Tax', 'OTHER', FALSE, 1000, 0)
ON CONFLICT (biller_code) DO NOTHING;

-- 6. Fee Structures (in paisa; 100 paisa = 1 BDT)
INSERT INTO fee_structures (txn_type, tier_name, min_amount, max_amount, fixed_fee, percentage_bps, min_fee, max_fee) VALUES
    ('SEND_MONEY', 'DEFAULT', 1000, 50000000, 500, 0, 500, 500),           -- Flat ৳5.00
    ('CASH_IN', 'DEFAULT', 5000, 50000000, 0, 0, 0, 0),                    -- Free for customer
    ('CASH_OUT', 'DEFAULT', 5000, 50000000, 0, 185, 500, 100000),          -- 1.85%, min ৳5
    ('ADD_MONEY', 'DEFAULT', 5000, 50000000, 0, 0, 0, 0),                  -- Free add money
    ('BANK_TRANSFER', 'DEFAULT', 10000, 50000000, 1000, 50, 1000, 10000),  -- ৳10 + 0.50%
    ('MERCHANT_PAYMENT', 'DEFAULT', 100, 50000000, 0, 150, 0, 50000),      -- 1.50% MDR deducted from merchant
    ('MOBILE_RECHARGE', 'DEFAULT', 1000, 1000000, 0, 0, 0, 0),             -- Free
    ('BILL_PAYMENT', 'DEFAULT', 1000, 50000000, 500, 0, 500, 5000),        -- ৳5 base
    ('REQUEST_PAYMENT', 'DEFAULT', 1000, 50000000, 500, 0, 500, 500);

-- 7. KYC-Tier Transaction Limits (in paisa)
INSERT INTO transaction_limits (kyc_tier, txn_type, per_txn_min, per_txn_max, daily_max_amount, daily_max_count, monthly_max_amount) VALUES
    ('BASIC', 'SEND_MONEY', 1000, 500000, 1000000, 10, 5000000),
    ('BASIC', 'CASH_OUT', 5000, 500000, 1000000, 5, 5000000),
    ('BASIC', 'MERCHANT_PAYMENT', 100, 1000000, 2000000, 20, 10000000),
    ('STANDARD', 'SEND_MONEY', 1000, 2500000, 5000000, 25, 25000000),
    ('STANDARD', 'CASH_IN', 5000, 3000000, 5000000, 15, 25000000),
    ('STANDARD', 'CASH_OUT', 5000, 2500000, 5000000, 10, 20000000),
    ('STANDARD', 'ADD_MONEY', 5000, 5000000, 10000000, 15, 50000000),
    ('STANDARD', 'BANK_TRANSFER', 10000, 5000000, 10000000, 10, 40000000),
    ('STANDARD', 'MERCHANT_PAYMENT', 100, 5000000, 10000000, 50, 50000000),
    ('STANDARD', 'MOBILE_RECHARGE', 1000, 500000, 1000000, 20, 5000000),
    ('STANDARD', 'BILL_PAYMENT', 1000, 5000000, 10000000, 20, 40000000),
    ('STANDARD', 'REQUEST_PAYMENT', 1000, 2500000, 5000000, 25, 25000000),
    ('ENHANCED', 'SEND_MONEY', 1000, 10000000, 25000000, 50, 100000000),
    ('ENHANCED', 'CASH_IN', 5000, 10000000, 25000000, 30, 100000000),
    ('ENHANCED', 'CASH_OUT', 5000, 10000000, 20000000, 20, 80000000),
    ('ENHANCED', 'ADD_MONEY', 5000, 20000000, 50000000, 30, 200000000),
    ('ENHANCED', 'BANK_TRANSFER', 10000, 20000000, 40000000, 20, 150000000),
    ('ENHANCED', 'MERCHANT_PAYMENT', 100, 20000000, 50000000, 100, 200000000),
    ('ENHANCED', 'MOBILE_RECHARGE', 1000, 1000000, 3000000, 30, 15000000),
    ('ENHANCED', 'BILL_PAYMENT', 1000, 20000000, 40000000, 30, 150000000),
    ('ENHANCED', 'REQUEST_PAYMENT', 1000, 10000000, 25000000, 50, 100000000)
ON CONFLICT (kyc_tier, txn_type) DO NOTHING;

-- 8. Risk Rules
INSERT INTO risk_rules (rule_code, name, description, threshold_value, window_seconds, action) VALUES
    ('HIGH_VELOCITY_TXN', 'High Transaction Frequency', 'Flags more than 8 outbound transactions within 10 minutes', 8, 600, 'ALERT'),
    ('LARGE_SINGLE_TRANSFER', 'Abnormally Large Single Transfer', 'Flags transactions >= 50,000 BDT (5,000,000 paisa)', 5000000, 86400, 'ALERT'),
    ('RAPID_CASHIN_CASHOUT', 'Rapid Cash-In then Cash-Out', 'Flags rapid cash-out within 15 minutes of cash-in', 900, 900, 'ALERT')
ON CONFLICT (rule_code) DO NOTHING;

-- 9. FAQ Articles
INSERT INTO faq_articles (category, question_en, question_bn, answer_en, answer_bn, sort_order) VALUES
    ('TRANSFERS', 'How do I send money on DeroPay?', 'ডেরোপে-তে কীভাবে টাকা পাঠাবো?', 'Go to Home -> Send Money, enter the recipient +880 mobile number or wallet ID, review fees, and confirm with your 5-digit PIN.', 'হোম থেকে সেন্ড মানি নির্বাচন করুন, প্রাপকের +৮৮০ মোবাইল নম্বর দিন, ফি দেখে আপনার ৫-ডিজিট পিন দিয়ে নিশ্চিত করুন।', 1),
    ('SECURITY', 'What happens if I enter the wrong PIN 5 times?', 'ভুল পিন ৫ বার দিলে কী হবে?', 'Your account is temporarily locked for 30 minutes to protect your funds. You can recover via OTP verification or contact support.', 'নিরাপত্তার জন্য আপনার অ্যাকাউন্ট ৩০ মিনিটের জন্য সাময়িকভাবে লক হবে। ওটিপি বা সাপোর্টের মাধ্যমে পুনরুদ্ধার করতে পারবেন।', 2),
    ('KYC', 'How do I increase my transaction limits?', 'কীভাবে লেনদেনের সীমা বাড়াবো?', 'Complete your NID & Selfie KYC verification in Profile -> KYC Status to upgrade from BASIC to STANDARD or ENHANCED tier.', 'প্রোফাইল -> কেওয়াইসি স্ট্যাটাস থেকে এনআইডি ও সেলফি যাচাই সম্পন্ন করে সীমা বাড়ান।', 3);

-- 10. System Settings
INSERT INTO system_settings (setting_key, setting_value, category) VALUES
    ('platform.localization', '{"defaultCountry":"BD","defaultCurrency":"BDT","phonePrefix":"+880","timezone":"Asia/Dhaka","supportedLanguages":["en","bn"]}'::jsonb, 'LOCALIZATION'),
    ('security.pin_policy', '{"pinLength":5,"maxFailedAttempts":5,"lockMinutes":30}'::jsonb, 'SECURITY'),
    ('security.otp_policy', '{"otpLength":6,"expirySeconds":300,"maxAttempts":3}'::jsonb, 'SECURITY'),
    ('compliance.notice', '{"sandboxBanking":true,"regulatoryApprovalRequiredForProduction":true}'::jsonb, 'COMPLIANCE')
ON CONFLICT (setting_key) DO NOTHING;
