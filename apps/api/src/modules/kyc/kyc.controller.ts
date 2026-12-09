import { BadRequestException, Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsArray, IsDateString, IsString, MinLength } from 'class-validator';
import { AuthUserContext, CurrentUser } from '../../common/auth/auth.decorators';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { CryptoService } from '../../common/crypto/crypto.service';
import { DatabaseService } from '../../database/database.service';
import { NotificationsService } from '../notifications/notifications.service';

class KycDocInput {
  @IsString()
  docType!: 'NID_FRONT' | 'NID_BACK' | 'SELFIE' | 'TRADE_LICENSE' | 'TIN_CERT';

  @IsString()
  storageKey!: string;
}

class SubmitKycDto {
  @ApiProperty({ example: '1995456789012' })
  @IsString()
  @MinLength(10)
  nidNumber!: string;

  @ApiProperty()
  @IsString()
  fullNameSubmitted!: string;

  @ApiProperty({ example: '1995-05-12' })
  @IsDateString()
  dateOfBirth!: string;

  @ApiProperty()
  @IsString()
  presentAddress!: string;

  @ApiProperty()
  @IsString()
  permanentAddress!: string;

  @ApiProperty({ type: [KycDocInput] })
  @IsArray()
  documents!: KycDocInput[];
}

@ApiTags('kyc')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('kyc')
export class KycController {
  constructor(
    private readonly db: DatabaseService,
    private readonly crypto: CryptoService,
    private readonly notifications: NotificationsService,
  ) {}

  @Post('submit')
  async submit(@CurrentUser() user: AuthUserContext, @Body() dto: SubmitKycDto) {
    if (!dto.documents?.length) {
      throw new BadRequestException('At least one KYC document reference is required');
    }

    const kycId = await this.db.withTransaction(async (client) => {
      const res = await client.query<{ kyc_id: string }>(
        `INSERT INTO kyc_applications (user_id, nid_number, full_name_submitted, date_of_birth, present_address, permanent_address, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'SUBMITTED') RETURNING kyc_id`,
        [
          user.userId,
          dto.nidNumber.trim(),
          dto.fullNameSubmitted.trim(),
          dto.dateOfBirth,
          dto.presentAddress,
          dto.permanentAddress,
        ],
      );
      const id = res.rows[0].kyc_id;

      for (const doc of dto.documents) {
        await client.query(
          `INSERT INTO kyc_documents (kyc_id, doc_type, storage_key, sha256_checksum)
           VALUES ($1, $2, $3, $4)`,
          [id, doc.docType, doc.storageKey, this.crypto.sha256(`${id}:${doc.docType}:${doc.storageKey}`)],
        );
      }

      await client.query(
        `INSERT INTO kyc_verification_history (kyc_id, previous_status, new_status, notes)
         VALUES ($1, NULL, 'SUBMITTED', 'Customer submitted KYC application')`,
        [id],
      );

      return id;
    });

    await this.notifications.send({
      userId: user.userId,
      eventType: 'KYC_SUBMITTED',
      title: 'KYC Application Received',
      body: 'Your KYC verification documents have been submitted for review.',
      referenceId: kycId,
    });

    return { kycId, status: 'SUBMITTED' };
  }

  @Get('status')
  async status(@CurrentUser() user: AuthUserContext) {
    const apps = await this.db.query(
      `SELECT kyc_id, nid_number, full_name_submitted, status, rejection_reason, submitted_at, reviewed_at
       FROM kyc_applications WHERE user_id = $1 ORDER BY submitted_at DESC`,
      [user.userId],
    );
    return { applications: apps.rows };
  }
}
