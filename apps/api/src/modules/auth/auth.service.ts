import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as crypto from 'crypto';
import { normalizeBdPhone } from '@deropay/shared';
import { CryptoService } from '../../common/crypto/crypto.service';
import { DatabaseService, DbClient } from '../../database/database.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  ChangePinDto,
  EnrollBiometricDto,
  LoginDto,
  RequestOtpDto,
  ResetPasswordDto,
  ResetPinDto,
  VerifyRegisterDto,
} from './auth.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly crypto: CryptoService,
    private readonly jwtService: JwtService,
    private readonly notifications: NotificationsService,
  ) {}

  async requestOtp(dto: RequestOtpDto) {
    let phone: string;
    try {
      phone = normalizeBdPhone(dto.phoneNumber);
    } catch (e: any) {
      throw new BadRequestException(e.message);
    }

    const userRes = await this.db.query<{ user_id: string }>(
      'SELECT user_id FROM users WHERE phone_number = $1',
      [phone],
    );
    const existingUser = userRes.rows[0];

    if (dto.purpose === 'REGISTER' && existingUser) {
      throw new ConflictException('Phone number is already registered');
    }
    if (dto.purpose !== 'REGISTER' && !existingUser) {
      throw new BadRequestException('No account found for this phone number');
    }

    // Throttle: max 5 OTPs per phone per 15 minutes
    const recentCount = await this.db.query<{ cnt: string }>(
      `SELECT COUNT(*) AS cnt FROM otp_verifications
       WHERE phone_number = $1 AND created_at > NOW() - INTERVAL '15 minutes'`,
      [phone],
    );
    if (Number(recentCount.rows[0]?.cnt ?? 0) >= 5) {
      throw new BadRequestException('Too many OTP requests. Please wait 15 minutes.');
    }

    const otp = this.crypto.generateNumericOtp(6);
    const otpHash = this.crypto.sha256(`${phone}:${dto.purpose}:${otp}`);
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    await this.db.query(
      `INSERT INTO otp_verifications (user_id, phone_number, purpose, otp_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [existingUser?.user_id ?? null, phone, dto.purpose, otpHash, expiresAt],
    );

    if (existingUser) {
      await this.notifications.send({
        userId: existingUser.user_id,
        channel: 'SMS',
        eventType: 'OTP_REQUESTED',
        title: 'DeroPay Verification Code',
        body: `Your verification code for ${dto.purpose} expires in 5 minutes. Never share your OTP with anyone.`,
      });
    }

    // OTP is only echoed back when no real SMS gateway exists: local dev, or an
    // explicitly flagged public demo (DEMO_MODE=true). Never enable with real users.
    const exposeOtp = process.env.NODE_ENV !== 'production' || process.env.DEMO_MODE === 'true';
    return {
      phoneNumber: phone,
      purpose: dto.purpose,
      expiresInSeconds: 300,
      message: 'OTP dispatched successfully',
      ...(exposeOtp ? { devOtpPreview: otp } : {}),
    };
  }

  private async verifyAndConsumeOtp(
    client: DbClient,
    phone: string,
    purpose: string,
    otp: string,
  ): Promise<void> {
    const res = await client.query<{
      otp_id: string;
      otp_hash: string;
      attempts: number;
      max_attempts: number;
      expires_at: Date;
      consumed_at: Date | null;
    }>(
      `SELECT otp_id, otp_hash, attempts, max_attempts, expires_at, consumed_at
       FROM otp_verifications
       WHERE phone_number = $1 AND purpose = $2 AND consumed_at IS NULL
       ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      [phone, purpose],
    );

    const record = res.rows[0];
    if (!record) {
      throw new BadRequestException('No active OTP found. Please request a new OTP.');
    }
    if (new Date(record.expires_at) <= new Date()) {
      throw new BadRequestException('OTP has expired');
    }
    if (record.attempts >= record.max_attempts) {
      throw new BadRequestException('OTP maximum verification attempts exceeded');
    }

    const candidateHash = this.crypto.sha256(`${phone}:${purpose}:${otp}`);
    if (candidateHash !== record.otp_hash) {
      await client.query('UPDATE otp_verifications SET attempts = attempts + 1 WHERE otp_id = $1', [
        record.otp_id,
      ]);
      throw new BadRequestException('Invalid OTP code');
    }

    await client.query('UPDATE otp_verifications SET consumed_at = NOW() WHERE otp_id = $1', [
      record.otp_id,
    ]);
  }

  async verifyRegister(dto: VerifyRegisterDto, ipAddress?: string, userAgent?: string) {
    let phone: string;
    try {
      phone = normalizeBdPhone(dto.phoneNumber);
    } catch (e: any) {
      throw new BadRequestException(e.message);
    }

    const passwordHash = await this.crypto.hashSecret(dto.password);
    const pinHash = await this.crypto.hashSecret(dto.pin);

    const result = await this.db.withTransaction(async (client) => {
      await this.verifyAndConsumeOtp(client, phone, 'REGISTER', dto.otp);

      const existing = await client.query('SELECT user_id FROM users WHERE phone_number = $1', [
        phone,
      ]);
      if (existing.rows.length > 0) {
        throw new ConflictException('Phone number already registered');
      }

      const userRes = await client.query<{ user_id: string; full_name: string; phone_number: string }>(
        `INSERT INTO users (full_name, phone_number, email, date_of_birth, status, kyc_tier)
         VALUES ($1, $2, $3, $4, 'ACTIVE', 'BASIC')
         RETURNING user_id, full_name, phone_number`,
        [dto.fullName.trim(), phone, dto.email ?? null, dto.dateOfBirth ?? null],
      );
      const user = userRes.rows[0];

      await client.query(
        `INSERT INTO user_credentials (user_id, password_hash, pin_hash, pin_updated_at)
         VALUES ($1, $2, $3, NOW())`,
        [user.user_id, passwordHash, pinHash],
      );

      // Default BDT wallet + linked Double-Entry Ledger Account
      const walletRes = await client.query<{ wallet_id: string }>(
        `INSERT INTO wallets (user_id, balance, currency, status)
         VALUES ($1, 0, 'BDT', 'ACTIVE') RETURNING wallet_id`,
        [user.user_id],
      );
      const walletId = walletRes.rows[0].wallet_id;

      await client.query(
        `INSERT INTO ledger_accounts (account_code, account_name, account_category, normal_balance, wallet_id, currency, is_system)
         VALUES ($1, $2, 'LIABILITY', 'CREDIT', $3, 'BDT', FALSE)`,
        [`USER_WALLET:${walletId}`, `${user.full_name} (BDT Wallet)`, walletId],
      );

      await client.query('INSERT INTO user_preferences (user_id) VALUES ($1)', [user.user_id]);
      await client.query('INSERT INTO notification_preferences (user_id) VALUES ($1)', [user.user_id]);

      const fp = dto.deviceFingerprint || `web-${crypto.randomUUID()}`;
      const deviceRes = await client.query<{ device_id: string }>(
        `INSERT INTO registered_devices (user_id, device_fingerprint, device_name, platform, is_trusted, last_ip)
         VALUES ($1, $2, $3, $4, TRUE, $5)
         RETURNING device_id`,
        [user.user_id, fp, dto.deviceName || 'Primary Device', dto.platform || 'WEB', ipAddress ?? null],
      );
      const deviceId = deviceRes.rows[0].device_id;

      const tokens = await this.createSessionTokens(
        client,
        user.user_id,
        deviceId,
        ipAddress,
        userAgent,
      );

      await client.query(
        `INSERT INTO security_logs (user_id, event_type, severity, ip_address, device_id, metadata)
         VALUES ($1, 'USER_REGISTERED', 'INFO', $2, $3, $4)`,
        [user.user_id, ipAddress ?? null, deviceId, JSON.stringify({ phone })],
      );

      return { user, walletId, deviceId, ...tokens };
    });

    await this.notifications.send({
      userId: result.user.user_id,
      eventType: 'ACCOUNT_VERIFIED',
      title: 'Welcome to DeroPay!',
      body: 'Your account and BDT digital wallet are ready. Complete KYC to unlock higher transaction limits.',
    });

    return {
      user: {
        userId: result.user.user_id,
        fullName: result.user.full_name,
        phoneNumber: result.user.phone_number,
        walletId: result.walletId,
      },
      deviceId: result.deviceId,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
    };
  }

  async login(dto: LoginDto, ipAddress?: string, userAgent?: string) {
    let phone: string;
    try {
      phone = normalizeBdPhone(dto.phoneNumber);
    } catch (e: any) {
      throw new BadRequestException(e.message);
    }

    const userRes = await this.db.query<{
      user_id: string;
      full_name: string;
      phone_number: string;
      status: string;
      kyc_tier: string;
      password_hash: string;
      failed_login_attempts: number;
      locked_until: Date | null;
    }>(
      `SELECT u.user_id, u.full_name, u.phone_number, u.status, u.kyc_tier,
              c.password_hash, c.failed_login_attempts, c.locked_until
       FROM users u
       JOIN user_credentials c ON c.user_id = u.user_id
       WHERE u.phone_number = $1`,
      [phone],
    );

    const user = userRes.rows[0];
    if (!user) {
      throw new UnauthorizedException('Invalid phone number or password');
    }

    if (user.status === 'SUSPENDED' || user.status === 'DEACTIVATED') {
      throw new ForbiddenException(`Account is ${user.status}`);
    }

    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      throw new ForbiddenException('Account temporarily locked due to failed login attempts');
    }

    const valid = await this.crypto.verifySecret(dto.password, user.password_hash);
    if (!valid) {
      const nextAttempts = user.failed_login_attempts + 1;
      const shouldLock = nextAttempts >= 5;
      await this.db.query(
        `UPDATE user_credentials
         SET failed_login_attempts = $1,
             locked_until = CASE WHEN $2 THEN NOW() + INTERVAL '30 minutes' ELSE NULL END,
             updated_at = NOW()
         WHERE user_id = $3`,
        [nextAttempts, shouldLock, user.user_id],
      );
      await this.db.query(
        `INSERT INTO security_logs (user_id, event_type, severity, ip_address, metadata)
         VALUES ($1, 'LOGIN_FAILED', $2, $3, $4)`,
        [
          user.user_id,
          shouldLock ? 'CRITICAL' : 'WARN',
          ipAddress ?? null,
          JSON.stringify({ attempt: nextAttempts, locked: shouldLock }),
        ],
      );
      if (shouldLock) {
        await this.notifications.send({
          userId: user.user_id,
          eventType: 'SECURITY_ALERT',
          title: 'Account Temporarily Locked',
          body: 'Multiple failed login attempts locked your account for 30 minutes.',
        });
      }
      throw new UnauthorizedException('Invalid phone number or password');
    }

    // Reset failed attempts & manage device trust / suspicious login detection
    const fp = dto.deviceFingerprint || 'default-web-fp';
    const sessionData = await this.db.withTransaction(async (client) => {
      await client.query(
        `UPDATE user_credentials
         SET failed_login_attempts = 0, locked_until = NULL, updated_at = NOW()
         WHERE user_id = $1`,
        [user.user_id],
      );

      const devRes = await client.query<{ device_id: string; is_trusted: boolean; revoked_at: Date | null }>(
        `SELECT device_id, is_trusted, revoked_at FROM registered_devices
         WHERE user_id = $1 AND device_fingerprint = $2`,
        [user.user_id, fp],
      );

      let deviceId: string;
      let isNewDevice = false;

      if (devRes.rows[0]) {
        if (devRes.rows[0].revoked_at) {
          throw new ForbiddenException('This device has been revoked. Please contact support or trust a new device.');
        }
        deviceId = devRes.rows[0].device_id;
        await client.query(
          'UPDATE registered_devices SET last_ip = $1, last_seen_at = NOW() WHERE device_id = $2',
          [ipAddress ?? null, deviceId],
        );
      } else {
        const existingDevCount = await client.query<{ cnt: string }>(
          'SELECT COUNT(*) AS cnt FROM registered_devices WHERE user_id = $1',
          [user.user_id],
        );
        isNewDevice = Number(existingDevCount.rows[0]?.cnt ?? 0) > 0;
        const insDev = await client.query<{ device_id: string }>(
          `INSERT INTO registered_devices (user_id, device_fingerprint, device_name, platform, is_trusted, last_ip)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING device_id`,
          [
            user.user_id,
            fp,
            dto.deviceName || 'New Browser/Device',
            dto.platform || 'WEB',
            !isNewDevice,
            ipAddress ?? null,
          ],
        );
        deviceId = insDev.rows[0].device_id;
      }

      const tokens = await this.createSessionTokens(client, user.user_id, deviceId, ipAddress, userAgent);

      await client.query(
        `INSERT INTO security_logs (user_id, event_type, severity, ip_address, device_id, metadata)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          user.user_id,
          isNewDevice ? 'SUSPICIOUS_LOGIN' : 'LOGIN_SUCCESS',
          isNewDevice ? 'WARN' : 'INFO',
          ipAddress ?? null,
          deviceId,
          JSON.stringify({ isNewDevice, deviceName: dto.deviceName || 'Web' }),
        ],
      );

      return { deviceId, isNewDevice, ...tokens };
    });

    await this.notifications.send({
      userId: user.user_id,
      eventType: sessionData.isNewDevice ? 'SECURITY_ALERT' : 'LOGIN_ALERT',
      title: sessionData.isNewDevice ? 'New Device Sign-In Detected' : 'New Login Activity',
      body: sessionData.isNewDevice
        ? `A new device (${dto.deviceName || 'Web'}) signed into your DeroPay account. Review active devices in Security Settings.`
        : `Successful sign-in to your DeroPay account.`,
    });

    // Fetch role profiles for immediate frontend routing
    const [merchantRes, agentRes, adminRes, walletRes] = await Promise.all([
      this.db.query('SELECT merchant_id, business_name, merchant_code, verification_status FROM merchants WHERE user_id = $1', [user.user_id]),
      this.db.query('SELECT agent_id, agent_code, location, verification_status FROM agents WHERE user_id = $1', [user.user_id]),
      this.db.query(
        `SELECT a.admin_id, r.role_name FROM admin_users a JOIN admin_roles r ON r.role_id = a.role_id WHERE a.user_id = $1 AND a.is_active = TRUE`,
        [user.user_id],
      ),
      this.db.query('SELECT wallet_id, balance, currency, status FROM wallets WHERE user_id = $1', [user.user_id]),
    ]);

    return {
      user: {
        userId: user.user_id,
        fullName: user.full_name,
        phoneNumber: user.phone_number,
        status: user.status,
        kycTier: user.kyc_tier,
        merchant: merchantRes.rows[0] ?? null,
        agent: agentRes.rows[0] ?? null,
        admin: adminRes.rows[0] ?? null,
        wallets: walletRes.rows,
      },
      deviceId: sessionData.deviceId,
      isNewDevice: sessionData.isNewDevice,
      accessToken: sessionData.accessToken,
      refreshToken: sessionData.refreshToken,
    };
  }

  private async createSessionTokens(
    client: DbClient,
    userId: string,
    deviceId: string,
    ipAddress?: string,
    userAgent?: string,
    existingFamilyId?: string,
  ) {
    const refreshSecret = this.crypto.generateToken(32);
    const refreshHash = this.crypto.sha256(refreshSecret);
    const tokenFamilyId = existingFamilyId || crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const sessionRes = await client.query<{ session_id: string }>(
      `INSERT INTO user_sessions (user_id, device_id, refresh_token_hash, token_family_id, ip_address, user_agent, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING session_id`,
      [userId, deviceId, refreshHash, tokenFamilyId, ipAddress ?? null, userAgent ?? null, expiresAt],
    );
    const sessionId = sessionRes.rows[0].session_id;

    const accessToken = await this.jwtService.signAsync(
      { sub: userId, sid: sessionId, type: 'access' },
      {
        secret: process.env.JWT_ACCESS_SECRET || 'change_me_dev_access_secret_at_least_32_chars_long',
        expiresIn: '15m',
      },
    );

    const refreshToken = await this.jwtService.signAsync(
      { sub: userId, sid: sessionId, fam: tokenFamilyId, jti: refreshSecret, type: 'refresh' },
      {
        secret: process.env.JWT_REFRESH_SECRET || 'change_me_dev_refresh_secret_at_least_32_chars_long',
        expiresIn: '7d',
      },
    );

    return { sessionId, accessToken, refreshToken };
  }

  async refreshTokens(rawRefreshToken: string, ipAddress?: string, userAgent?: string) {
    let payload: { sub: string; sid: string; fam: string; jti: string; type?: string };
    try {
      payload = await this.jwtService.verifyAsync(rawRefreshToken, {
        secret: process.env.JWT_REFRESH_SECRET || 'change_me_dev_refresh_secret_at_least_32_chars_long',
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    if (payload.type !== 'refresh' || !payload.jti) {
      throw new UnauthorizedException('Malformed refresh token');
    }

    const tokenHash = this.crypto.sha256(payload.jti);

    const outcome = await this.db.withTransaction(async (client) => {
      const res = await client.query<{
        session_id: string;
        user_id: string;
        device_id: string;
        refresh_token_hash: string;
        token_family_id: string;
        is_revoked: boolean;
        expires_at: Date;
      }>(
        'SELECT * FROM user_sessions WHERE session_id = $1 FOR UPDATE',
        [payload.sid],
      );

      const session = res.rows[0];
      if (!session) {
        throw new UnauthorizedException('Session not found');
      }

      // Replay detection: if a revoked refresh token is presented, revoke the entire token family and commit!
      if (session.is_revoked || session.refresh_token_hash !== tokenHash) {
        await client.query(
          'UPDATE user_sessions SET is_revoked = TRUE WHERE token_family_id = $1',
          [session.token_family_id],
        );
        await client.query(
          `INSERT INTO security_logs (user_id, event_type, severity, ip_address, metadata)
           VALUES ($1, 'REFRESH_TOKEN_REUSE_DETECTED', 'CRITICAL', $2, $3)`,
          [session.user_id, ipAddress ?? null, JSON.stringify({ familyId: session.token_family_id })],
        );
        return { reuseDetected: true as const };
      }

      if (new Date(session.expires_at) <= new Date()) {
        throw new UnauthorizedException('Refresh token expired');
      }

      // Revoke old session and rotate within the same family
      await client.query('UPDATE user_sessions SET is_revoked = TRUE WHERE session_id = $1', [
        session.session_id,
      ]);

      const nextTokens = await this.createSessionTokens(
        client,
        session.user_id,
        session.device_id,
        ipAddress,
        userAgent,
        session.token_family_id,
      );

      return {
        reuseDetected: false as const,
        accessToken: nextTokens.accessToken,
        refreshToken: nextTokens.refreshToken,
      };
    });

    if (outcome.reuseDetected) {
      throw new UnauthorizedException('Refresh token reuse detected. All sessions in family revoked.');
    }

    return {
      accessToken: outcome.accessToken,
      refreshToken: outcome.refreshToken,
    };
  }

  async logout(userId: string, sessionId: string) {
    await this.db.query(
      'UPDATE user_sessions SET is_revoked = TRUE WHERE session_id = $1 AND user_id = $2',
      [sessionId, userId],
    );
    return { success: true };
  }

  async listSessionsAndActivity(userId: string) {
    const [sessions, devices, logs] = await Promise.all([
      this.db.query(
        `SELECT s.session_id, s.ip_address, s.user_agent, s.is_revoked, s.last_active_at, s.created_at,
                d.device_name, d.platform, d.is_trusted
         FROM user_sessions s
         LEFT JOIN registered_devices d ON d.device_id = s.device_id
         WHERE s.user_id = $1 AND s.is_revoked = FALSE AND s.expires_at > NOW()
         ORDER BY s.last_active_at DESC`,
        [userId],
      ),
      this.db.query(
        `SELECT device_id, device_name, platform, is_trusted, biometric_enrolled, last_ip, last_seen_at, revoked_at
         FROM registered_devices WHERE user_id = $1 ORDER BY last_seen_at DESC`,
        [userId],
      ),
      this.db.query(
        `SELECT log_id, event_type, severity, ip_address, metadata, created_at
         FROM security_logs WHERE user_id = $1 ORDER BY created_at DESC LIMIT 25`,
        [userId],
      ),
    ]);

    return {
      activeSessions: sessions.rows,
      devices: devices.rows,
      recentActivity: logs.rows,
    };
  }

  async revokeSession(userId: string, targetSessionId: string) {
    await this.db.query(
      'UPDATE user_sessions SET is_revoked = TRUE WHERE session_id = $1 AND user_id = $2',
      [targetSessionId, userId],
    );
    return { success: true };
  }

  async trustDevice(userId: string, deviceId: string) {
    await this.db.query(
      'UPDATE registered_devices SET is_trusted = TRUE, revoked_at = NULL WHERE device_id = $1 AND user_id = $2',
      [deviceId, userId],
    );
    return { success: true };
  }

  async revokeDevice(userId: string, deviceId: string) {
    await this.db.withTransaction(async (client) => {
      await client.query(
        'UPDATE registered_devices SET is_trusted = FALSE, revoked_at = NOW() WHERE device_id = $1 AND user_id = $2',
        [deviceId, userId],
      );
      await client.query(
        'UPDATE user_sessions SET is_revoked = TRUE WHERE device_id = $1 AND user_id = $2',
        [deviceId, userId],
      );
    });
    return { success: true };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const phone = normalizeBdPhone(dto.phoneNumber);
    const newHash = await this.crypto.hashSecret(dto.newPassword);

    await this.db.withTransaction(async (client) => {
      await this.verifyAndConsumeOtp(client, phone, 'RESET_PASSWORD', dto.otp);
      const userRes = await client.query<{ user_id: string }>(
        'SELECT user_id FROM users WHERE phone_number = $1',
        [phone],
      );
      const user = userRes.rows[0];
      if (!user) throw new BadRequestException('User not found');

      await client.query(
        `UPDATE user_credentials
         SET password_hash = $1, failed_login_attempts = 0, locked_until = NULL, updated_at = NOW()
         WHERE user_id = $2`,
        [newHash, user.user_id],
      );
      await client.query('UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = $1', [
        user.user_id,
      ]);
      await client.query(
        `INSERT INTO security_logs (user_id, event_type, severity) VALUES ($1, 'PASSWORD_CHANGED', 'WARN')`,
        [user.user_id],
      );
    });

    return { success: true, message: 'Password updated and existing sessions revoked.' };
  }

  async changePin(userId: string, dto: ChangePinDto) {
    const credRes = await this.db.query<{ pin_hash: string | null }>(
      'SELECT pin_hash FROM user_credentials WHERE user_id = $1',
      [userId],
    );
    const currentHash = credRes.rows[0]?.pin_hash;
    if (!currentHash || !(await this.crypto.verifySecret(dto.currentPin, currentHash))) {
      throw new UnauthorizedException('Current PIN is incorrect');
    }

    const newPinHash = await this.crypto.hashSecret(dto.newPin);
    await this.db.query(
      'UPDATE user_credentials SET pin_hash = $1, pin_updated_at = NOW(), failed_pin_attempts = 0 WHERE user_id = $2',
      [newPinHash, userId],
    );
    await this.db.query(
      `INSERT INTO security_logs (user_id, event_type, severity) VALUES ($1, 'PIN_CHANGED', 'INFO')`,
      [userId],
    );
    return { success: true };
  }

  async resetPin(userId: string, phoneNumber: string, dto: ResetPinDto) {
    const credRes = await this.db.query<{ password_hash: string }>(
      'SELECT password_hash FROM user_credentials WHERE user_id = $1',
      [userId],
    );
    if (!credRes.rows[0] || !(await this.crypto.verifySecret(dto.password, credRes.rows[0].password_hash))) {
      throw new UnauthorizedException('Invalid account password');
    }

    const newPinHash = await this.crypto.hashSecret(dto.newPin);
    await this.db.withTransaction(async (client) => {
      await this.verifyAndConsumeOtp(client, phoneNumber, 'RESET_PIN', dto.otp);
      await client.query(
        'UPDATE user_credentials SET pin_hash = $1, pin_updated_at = NOW(), failed_pin_attempts = 0, locked_until = NULL WHERE user_id = $2',
        [newPinHash, userId],
      );
    });
    return { success: true };
  }

  async enrollBiometric(userId: string, dto: EnrollBiometricDto) {
    await this.db.withTransaction(async (client) => {
      await client.query(
        'UPDATE user_credentials SET biometric_public_key = $1, updated_at = NOW() WHERE user_id = $2',
        [dto.publicKey, userId],
      );
      await client.query(
        'UPDATE registered_devices SET biometric_enrolled = TRUE WHERE device_id = $1 AND user_id = $2',
        [dto.deviceId, userId],
      );
      await client.query('UPDATE user_preferences SET biometric_enabled = TRUE WHERE user_id = $1', [
        userId,
      ]);
    });
    return { success: true };
  }

  async verifyUserPinStandalone(userId: string, pin: string): Promise<void> {
    const outcome = await this.db.withTransaction(async (client) => {
      const res = await client.query<{
        pin_hash: string | null;
        failed_pin_attempts: number;
        locked_until: Date | null;
      }>(
        'SELECT pin_hash, failed_pin_attempts, locked_until FROM user_credentials WHERE user_id = $1 FOR UPDATE',
        [userId],
      );
      const cred = res.rows[0];
      if (!cred || !cred.pin_hash) {
        return { kind: 'BAD_REQ' as const, message: 'Transaction PIN is not configured' };
      }
      if (cred.locked_until && new Date(cred.locked_until) > new Date()) {
        return {
          kind: 'FORBIDDEN' as const,
          message: 'Account PIN is temporarily locked due to repeated invalid attempts',
        };
      }

      const ok = await this.crypto.verifySecret(pin, cred.pin_hash);
      if (!ok) {
        const next = cred.failed_pin_attempts + 1;
        const shouldLock = next >= 5;
        await client.query(
          `UPDATE user_credentials
           SET failed_pin_attempts = $1,
               locked_until = CASE WHEN $2 THEN NOW() + INTERVAL '30 minutes' ELSE NULL END
           WHERE user_id = $3`,
          [next, shouldLock, userId],
        );
        await client.query(
          `INSERT INTO security_logs (user_id, event_type, severity, metadata)
           VALUES ($1, $2, $3, $4)`,
          [
            userId,
            shouldLock ? 'PIN_LOCKED' : 'PIN_FAILED',
            shouldLock ? 'CRITICAL' : 'WARN',
            JSON.stringify({ attempt: next }),
          ],
        );
        return {
          kind: 'UNAUTHORIZED' as const,
          shouldLock,
          message: shouldLock
            ? 'Too many incorrect PIN attempts. Account locked for 30 minutes.'
            : `Invalid transaction PIN (${5 - next} attempts remaining)`,
        };
      }

      if (cred.failed_pin_attempts > 0) {
        await client.query('UPDATE user_credentials SET failed_pin_attempts = 0 WHERE user_id = $1', [
          userId,
        ]);
      }
      return { kind: 'OK' as const };
    });

    if (outcome.kind === 'BAD_REQ') throw new BadRequestException(outcome.message);
    if (outcome.kind === 'FORBIDDEN') throw new ForbiddenException(outcome.message);
    if (outcome.kind === 'UNAUTHORIZED') {
      if (outcome.shouldLock) {
        await this.notifications.send({
          userId,
          eventType: 'SECURITY_ALERT',
          title: 'Transaction PIN Locked',
          body: '5 consecutive incorrect PIN attempts locked transactions for 30 minutes.',
        });
      }
      throw new UnauthorizedException(outcome.message);
    }
  }
}
