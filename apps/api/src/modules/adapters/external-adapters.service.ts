import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';

export interface BankTransferAdapterResult {
  externalReference: string;
  providerStatus: 'SETTLED' | 'INITIATED' | 'FAILED';
  isSandboxMock: boolean;
  message: string;
}

export interface TelcoRechargeAdapterResult {
  providerTxnId: string;
  status: 'COMPLETED' | 'FAILED';
  isSandboxMock: boolean;
}

export interface BillFetchResult {
  consumerAccountNo: string;
  billingPeriod: string;
  billAmountMinor: string;
  dueDate: string;
  isSandboxMock: boolean;
}

export interface BillPayAdapterResult {
  providerReceiptNo: string;
  status: 'PAID' | 'FAILED';
  isSandboxMock: boolean;
}

@Injectable()
export class ExternalAdaptersService {
  async executeBankTransfer(params: {
    adapterKey: string;
    direction: 'INBOUND_ADD_MONEY' | 'OUTBOUND_BANK_TRANSFER';
    accountNumber: string;
    amountMinor: bigint;
  }): Promise<BankTransferAdapterResult> {
    const mode = process.env.BANK_ADAPTER_MODE || 'SANDBOX';
    if (mode !== 'SANDBOX') {
      throw new Error(
        `Production bank adapter (${params.adapterKey}) requires licensed NPSB/BEFTN API credentials.`,
      );
    }
    return {
      externalReference: `SBX-BNK-${crypto.randomBytes(5).toString('hex').toUpperCase()}`,
      providerStatus: 'SETTLED',
      isSandboxMock: true,
      message: `Sandbox mock ${params.direction} processed via ${params.adapterKey}`,
    };
  }

  async executeTelcoRecharge(params: {
    operatorCode: string;
    targetPhone: string;
    amountMinor: bigint;
    connectionType: 'PREPAID' | 'POSTPAID';
  }): Promise<TelcoRechargeAdapterResult> {
    const mode = process.env.TELCO_ADAPTER_MODE || 'SANDBOX';
    if (mode !== 'SANDBOX') {
      throw new Error(`Production telco gateway (${params.operatorCode}) requires commercial API credentials.`);
    }
    return {
      providerTxnId: `SBX-TEL-${params.operatorCode}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      status: 'COMPLETED',
      isSandboxMock: true,
    };
  }

  async fetchUtilityBill(billerCode: string, consumerAccountNo: string): Promise<BillFetchResult> {
    // Deterministic sandbox bill calculation from account number hash
    const hash = crypto.createHash('sha256').update(`${billerCode}:${consumerAccountNo}`).digest();
    const bdtAmount = 350 + (hash.readUInt16BE(0) % 2400);
    const now = new Date();
    const billingPeriod = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    return {
      consumerAccountNo,
      billingPeriod,
      billAmountMinor: (BigInt(bdtAmount) * 100n).toString(),
      dueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
      isSandboxMock: true,
    };
  }

  async payUtilityBill(billerCode: string, consumerAccountNo: string): Promise<BillPayAdapterResult> {
    const mode = process.env.BILLER_ADAPTER_MODE || 'SANDBOX';
    if (mode !== 'SANDBOX') {
      throw new Error(`Production biller gateway (${billerCode}) requires commercial aggregator credentials.`);
    }
    return {
      providerReceiptNo: `SBX-BIL-${billerCode}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      status: 'PAID',
      isSandboxMock: true,
    };
  }
}
