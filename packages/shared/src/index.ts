export enum UserStatus {
  PENDING_KYC = 'PENDING_KYC',
  ACTIVE = 'ACTIVE',
  SUSPENDED = 'SUSPENDED',
  LOCKED = 'LOCKED',
  DEACTIVATED = 'DEACTIVATED',
}

export enum KycTier {
  BASIC = 'BASIC',
  STANDARD = 'STANDARD',
  ENHANCED = 'ENHANCED',
}

export enum WalletStatus {
  ACTIVE = 'ACTIVE',
  FROZEN = 'FROZEN',
  CLOSED = 'CLOSED',
}

export enum TransactionType {
  SEND_MONEY = 'SEND_MONEY',
  CASH_IN = 'CASH_IN',
  CASH_OUT = 'CASH_OUT',
  ADD_MONEY = 'ADD_MONEY',
  BANK_TRANSFER = 'BANK_TRANSFER',
  MERCHANT_PAYMENT = 'MERCHANT_PAYMENT',
  MOBILE_RECHARGE = 'MOBILE_RECHARGE',
  BILL_PAYMENT = 'BILL_PAYMENT',
  REQUEST_PAYMENT = 'REQUEST_PAYMENT',
  REFUND = 'REFUND',
  REVERSAL = 'REVERSAL',
  SETTLEMENT = 'SETTLEMENT',
}

export enum TransactionStatus {
  PENDING = 'PENDING',
  PROCESSING = 'PROCESSING',
  SUCCESSFUL = 'SUCCESSFUL',
  FAILED = 'FAILED',
  REVERSED = 'REVERSED',
  REFUNDED = 'REFUNDED',
}

export enum LedgerEntryType {
  DEBIT = 'DEBIT',
  CREDIT = 'CREDIT',
}

export enum Role {
  CUSTOMER = 'CUSTOMER',
  MERCHANT = 'MERCHANT',
  MERCHANT_STAFF = 'MERCHANT_STAFF',
  AGENT = 'AGENT',
  SUPPORT_AGENT = 'SUPPORT_AGENT',
  FINANCE_ADMIN = 'FINANCE_ADMIN',
  COMPLIANCE_OFFICER = 'COMPLIANCE_OFFICER',
  SUPER_ADMIN = 'SUPER_ADMIN',
}

/**
 * Convert a decimal string or integer amount into integer minor units (paisa)
 * strictly without floating-point arithmetic.
 */
export function parseAmountToMinorUnits(input: string | number): bigint {
  const str = typeof input === 'number' ? input.toFixed(2) : input.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(str)) {
    throw new Error(`Invalid monetary amount format: "${input}"`);
  }
  const [wholePart, fracPart = ''] = str.split('.');
  const paddedFrac = (fracPart + '00').slice(0, 2);
  const result = BigInt(wholePart) * 100n + BigInt(paddedFrac);
  if (result <= 0n) {
    throw new Error('Monetary amount must be greater than zero');
  }
  return result;
}

/**
 * Format minor units (paisa) into display string without float math.
 */
export function formatMinorUnits(
  minorUnits: bigint | number | string,
  currency = 'BDT',
  locale: 'en' | 'bn' = 'en',
): string {
  const value = typeof minorUnits === 'bigint' ? minorUnits : BigInt(minorUnits);
  const isNegative = value < 0n;
  const abs = isNegative ? -value : value;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, '0');
  const formattedWhole = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const symbol = currency === 'BDT' ? '৳' : `${currency} `;
  const sign = isNegative ? '-' : '';
  const output = `${sign}${symbol}${formattedWhole}.${frac}`;
  if (locale === 'bn') {
    const bnDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
    return output.replace(/\d/g, (d) => bnDigits[Number(d)]);
  }
  return output;
}

/**
 * Normalize Bangladesh mobile number to E.164 (+8801XXXXXXXXX).
 */
export function normalizeBdPhone(raw: string): string {
  const cleaned = raw.replace(/[\s\-()]/g, '');
  let normalized = cleaned;
  if (/^01[3-9]\d{8}$/.test(cleaned)) {
    normalized = `+88${cleaned}`;
  } else if (/^8801[3-9]\d{8}$/.test(cleaned)) {
    normalized = `+${cleaned}`;
  }
  if (!/^\+8801[3-9]\d{8}$/.test(normalized)) {
    throw new Error(`Invalid Bangladesh phone number: "${raw}"`);
  }
  return normalized;
}

/**
 * Compute integer basis-point fee using BigInt rounding half-up.
 */
export function calculateBpsFee(
  amountMinor: bigint,
  fixedFeeMinor: bigint,
  bps: number,
  minFeeMinor = 0n,
  maxFeeMinor = 0n,
): bigint {
  const variable = (amountMinor * BigInt(bps) + 5000n) / 10000n;
  let total = fixedFeeMinor + variable;
  if (minFeeMinor > 0n && total < minFeeMinor) {
    total = minFeeMinor;
  }
  if (maxFeeMinor > 0n && total > maxFeeMinor) {
    total = maxFeeMinor;
  }
  return total;
}
