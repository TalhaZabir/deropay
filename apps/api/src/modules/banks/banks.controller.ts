import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Headers,
  NotFoundException,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { parseAmountToMinorUnits, TransactionType } from '@deropay/shared';
import { AuthUserContext, CurrentUser } from '../../common/auth/auth.decorators';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { DatabaseService } from '../../database/database.service';
import { ExternalAdaptersService } from '../adapters/external-adapters.service';
import { TransactionEngineService } from '../transactions/transaction-engine.service';

@ApiTags('banks & bank-accounts')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class BanksController {
  constructor(
    private readonly db: DatabaseService,
    private readonly adapters: ExternalAdaptersService,
    private readonly engine: TransactionEngineService,
  ) {}

  @Get('banks')
  async listBanks() {
    const res = await this.db.query(
      `SELECT b.*, bi.integration_id, bi.adapter_key, bi.mode
       FROM banks b
       LEFT JOIN bank_integrations bi ON bi.bank_id = b.bank_id AND bi.is_active = TRUE
       WHERE b.is_active = TRUE
       ORDER BY b.bank_name ASC`,
    );
    return { items: res.rows };
  }

  @Get('bank-accounts')
  async listAccounts(@CurrentUser() user: AuthUserContext) {
    const res = await this.db.query(
      `SELECT ba.*, b.bank_name, b.branch_name, b.bank_code
       FROM bank_accounts ba
       JOIN banks b ON b.bank_id = ba.bank_id
       WHERE ba.user_id = $1
       ORDER BY ba.created_at DESC`,
      [user.userId],
    );
    return { items: res.rows };
  }

  @Post('bank-accounts')
  async linkAccount(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      bankId: string;
      accountNumber: string;
      accountType: 'SAVINGS' | 'CURRENT' | 'MFS_LINK';
      accountHolderName: string;
    },
  ) {
    const existing = await this.db.query(
      'SELECT account_id FROM bank_accounts WHERE bank_id = $1 AND account_number = $2',
      [body.bankId, body.accountNumber.trim()],
    );
    if (existing.rows[0]) {
      throw new ConflictException('This bank account is already linked');
    }

    const res = await this.db.query(
      `INSERT INTO bank_accounts (user_id, bank_id, account_number, account_type, account_holder_name, is_verified)
       VALUES ($1, $2, $3, $4, $5, TRUE) RETURNING *`,
      [
        user.userId,
        body.bankId,
        body.accountNumber.trim(),
        body.accountType,
        body.accountHolderName.trim(),
      ],
    );
    return {
      ...res.rows[0],
      verificationMode: process.env.BANK_ADAPTER_MODE || 'SANDBOX',
    };
  }

  @Delete('bank-accounts/:id')
  async removeAccount(@CurrentUser() user: AuthUserContext, @Param('id') id: string) {
    await this.db.query('DELETE FROM bank_accounts WHERE account_id = $1 AND user_id = $2', [
      id,
      user.userId,
    ]);
    return { success: true };
  }

  @Post('bank-accounts/:id/add-money')
  async addMoneyFromBank(
    @CurrentUser() user: AuthUserContext,
    @Param('id') accountId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: { amount: string | number; pin: string },
  ) {
    const accRes = await this.db.query<{
      account_id: string;
      account_number: string;
      is_verified: boolean;
      integration_id: string;
      adapter_key: string;
      bank_name: string;
    }>(
      `SELECT ba.account_id, ba.account_number, ba.is_verified, bi.integration_id, bi.adapter_key, b.bank_name
       FROM bank_accounts ba
       JOIN banks b ON b.bank_id = ba.bank_id
       JOIN bank_integrations bi ON bi.bank_id = b.bank_id AND bi.is_active = TRUE
       WHERE ba.account_id = $1 AND ba.user_id = $2`,
      [accountId, user.userId],
    );
    const acc = accRes.rows[0];
    if (!acc) throw new NotFoundException('Linked bank account not found');
    if (!acc.is_verified) throw new BadRequestException('Bank account is not verified');

    const amountMinor = parseAmountToMinorUnits(body.amount);
    const walletRes = await this.db.query<{ wallet_id: string }>(
      `SELECT wallet_id FROM wallets WHERE user_id = $1 AND currency = 'BDT'`,
      [user.userId],
    );
    const walletId = walletRes.rows[0]?.wallet_id;
    if (!walletId) throw new NotFoundException('BDT wallet not found');

    const adapterResult = await this.adapters.executeBankTransfer({
      adapterKey: acc.adapter_key,
      direction: 'INBOUND_ADD_MONEY',
      accountNumber: acc.account_number,
      amountMinor,
    });
    if (adapterResult.providerStatus === 'FAILED') {
      throw new BadRequestException('Bank gateway declined inbound transfer');
    }

    const txn = await this.engine.execute({
      actorUserId: user.userId,
      pin: body.pin,
      idempotencyKey,
      endpoint: `POST /bank-accounts/${accountId}/add-money`,
      txnType: TransactionType.ADD_MONEY,
      amountMinor,
      receiverWalletId: walletId,
      note: `Add Money from ${acc.bank_name} (${adapterResult.isSandboxMock ? 'Sandbox Mock' : 'Live'})`,
      metadata: { externalReference: adapterResult.externalReference, isSandboxMock: adapterResult.isSandboxMock },
      postCommit: async (client, txnId) => {
        await client.query(
          `INSERT INTO bank_transfers (transaction_id, bank_account_id, integration_id, direction, external_reference, provider_status, is_sandbox_mock, settled_at)
           VALUES ($1, $2, $3, 'INBOUND_ADD_MONEY', $4, $5, $6, NOW())`,
          [txnId, acc.account_id, acc.integration_id, adapterResult.externalReference, adapterResult.providerStatus, adapterResult.isSandboxMock],
        );
      },
    });

    return {
      ...txn,
      isSandboxMock: adapterResult.isSandboxMock,
      externalReference: adapterResult.externalReference,
    };
  }

  @Post('bank-accounts/:id/transfer')
  async transferToBank(
    @CurrentUser() user: AuthUserContext,
    @Param('id') accountId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: { amount: string | number; pin: string; note?: string },
  ) {
    const accRes = await this.db.query<{
      account_id: string;
      account_number: string;
      is_verified: boolean;
      integration_id: string;
      adapter_key: string;
      bank_name: string;
    }>(
      `SELECT ba.account_id, ba.account_number, ba.is_verified, bi.integration_id, bi.adapter_key, b.bank_name
       FROM bank_accounts ba
       JOIN banks b ON b.bank_id = ba.bank_id
       JOIN bank_integrations bi ON bi.bank_id = b.bank_id AND bi.is_active = TRUE
       WHERE ba.account_id = $1 AND ba.user_id = $2`,
      [accountId, user.userId],
    );
    const acc = accRes.rows[0];
    if (!acc) throw new NotFoundException('Linked bank account not found');
    if (!acc.is_verified) throw new BadRequestException('Bank account is not verified');

    const amountMinor = parseAmountToMinorUnits(body.amount);
    const walletRes = await this.db.query<{ wallet_id: string }>(
      `SELECT wallet_id FROM wallets WHERE user_id = $1 AND currency = 'BDT'`,
      [user.userId],
    );
    const walletId = walletRes.rows[0]?.wallet_id;
    if (!walletId) throw new NotFoundException('BDT wallet not found');

    const adapterResult = await this.adapters.executeBankTransfer({
      adapterKey: acc.adapter_key,
      direction: 'OUTBOUND_BANK_TRANSFER',
      accountNumber: acc.account_number,
      amountMinor,
    });

    const txn = await this.engine.execute({
      actorUserId: user.userId,
      pin: body.pin,
      idempotencyKey,
      endpoint: `POST /bank-accounts/${accountId}/transfer`,
      txnType: TransactionType.BANK_TRANSFER,
      amountMinor,
      senderWalletId: walletId,
      note: body.note || `Bank Transfer to ${acc.bank_name}`,
      metadata: { externalReference: adapterResult.externalReference, isSandboxMock: adapterResult.isSandboxMock },
      postCommit: async (client, txnId) => {
        await client.query(
          `INSERT INTO bank_transfers (transaction_id, bank_account_id, integration_id, direction, external_reference, provider_status, is_sandbox_mock, settled_at)
           VALUES ($1, $2, $3, 'OUTBOUND_BANK_TRANSFER', $4, $5, $6, NOW())`,
          [txnId, acc.account_id, acc.integration_id, adapterResult.externalReference, adapterResult.providerStatus, adapterResult.isSandboxMock],
        );
      },
    });

    return {
      ...txn,
      isSandboxMock: adapterResult.isSandboxMock,
      externalReference: adapterResult.externalReference,
    };
  }
}
