import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';

@Injectable()
export class CryptoService {
  private readonly encryptionKey: Buffer;
  private readonly qrSecret: string;

  constructor() {
    const rawKey =
      process.env.FIELD_ENCRYPTION_KEY ||
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    // Accept a 64-char hex key directly; otherwise derive a 256-bit key from the
    // provided secret (e.g. a Render-generated random value) via SHA-256.
    this.encryptionKey = /^[0-9a-fA-F]{64}$/.test(rawKey)
      ? Buffer.from(rawKey, 'hex')
      : crypto.createHash('sha256').update(rawKey).digest();
    this.qrSecret = process.env.QR_HMAC_SECRET || 'deropay_dev_qr_hmac_secret_change_in_prod';
  }

  async hashSecret(plain: string): Promise<string> {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(plain, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
        if (err) reject(err);
        else resolve(key);
      });
    });
    return `scrypt$${salt}$${derived.toString('hex')}`;
  }

  async verifySecret(plain: string, storedHash: string): Promise<boolean> {
    const parts = storedHash.split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') {
      return false;
    }
    const [, salt, hexKey] = parts;
    const expected = Buffer.from(hexKey, 'hex');
    const derived = await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(plain, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
        if (err) reject(err);
        else resolve(key);
      });
    });
    if (expected.length !== derived.length) {
      return false;
    }
    return crypto.timingSafeEqual(expected, derived);
  }

  sha256(input: string): string {
    return crypto.createHash('sha256').update(input).digest('hex');
  }

  generateNumericOtp(length = 6): string {
    const max = 10 ** length;
    const num = crypto.randomInt(0, max);
    return num.toString().padStart(length, '0');
  }

  generateToken(bytes = 32): string {
    return crypto.randomBytes(bytes).toString('hex');
  }

  signQrPayload(canonicalPayload: string): string {
    return crypto.createHmac('sha256', this.qrSecret).update(canonicalPayload).digest('hex');
  }

  verifyQrSignature(canonicalPayload: string, signature: string): boolean {
    const expected = this.signQrPayload(canonicalPayload);
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(signature, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  encryptField(plaintext: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('hex')}.${tag.toString('hex')}.${encrypted.toString('hex')}`;
  }

  decryptField(payload: string): string {
    const [ivHex, tagHex, encHex] = payload.split('.');
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      this.encryptionKey,
      Buffer.from(ivHex, 'hex'),
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(encHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  }
}
