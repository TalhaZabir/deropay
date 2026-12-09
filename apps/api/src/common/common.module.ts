import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuditService } from './audit/audit.service';
import { JwtAuthGuard, RolesGuard } from './auth/jwt-auth.guard';
import { CryptoService } from './crypto/crypto.service';

@Global()
@Module({
  imports: [
    JwtModule.register({
      secret: process.env.JWT_ACCESS_SECRET || 'change_me_dev_access_secret_at_least_32_chars_long',
      signOptions: { expiresIn: '15m' },
    }),
  ],
  providers: [CryptoService, AuditService, JwtAuthGuard, RolesGuard],
  exports: [JwtModule, CryptoService, AuditService, JwtAuthGuard, RolesGuard],
})
export class CommonModule {}
