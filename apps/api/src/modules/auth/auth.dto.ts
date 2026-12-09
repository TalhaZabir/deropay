import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsEmail, IsEnum, IsOptional, IsString, Length, Matches, MinLength } from 'class-validator';

export class RequestOtpDto {
  @ApiProperty({ example: '01711000001' })
  @IsString()
  phoneNumber!: string;

  @ApiProperty({ enum: ['REGISTER', 'LOGIN_MFA', 'RESET_PASSWORD', 'RESET_PIN', 'CASH_OUT_VERIFY', 'HIGH_VALUE_TXN'] })
  @IsEnum(['REGISTER', 'LOGIN_MFA', 'RESET_PASSWORD', 'RESET_PIN', 'CASH_OUT_VERIFY', 'HIGH_VALUE_TXN'])
  purpose!: 'REGISTER' | 'LOGIN_MFA' | 'RESET_PASSWORD' | 'RESET_PIN' | 'CASH_OUT_VERIFY' | 'HIGH_VALUE_TXN';
}

export class VerifyRegisterDto {
  @ApiProperty({ example: '01711000001' })
  @IsString()
  phoneNumber!: string;

  @ApiProperty({ example: '123456' })
  @IsString()
  @Length(6, 6)
  otp!: string;

  @ApiProperty({ example: 'Rahim Uddin' })
  @IsString()
  @MinLength(2)
  fullName!: string;

  @ApiPropertyOptional({ example: 'rahim@example.com' })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ example: '1995-05-12' })
  @IsOptional()
  @IsDateString()
  dateOfBirth?: string;

  @ApiProperty({ minLength: 8 })
  @IsString()
  @MinLength(8)
  password!: string;

  @ApiProperty({ example: '12345', description: '5-digit transaction PIN' })
  @IsString()
  @Matches(/^\d{5}$/, { message: 'Transaction PIN must be exactly 5 digits' })
  pin!: string;

  @ApiPropertyOptional({ example: 'web-browser-fp-1' })
  @IsOptional()
  @IsString()
  deviceFingerprint?: string;

  @ApiPropertyOptional({ example: 'Chrome on Windows' })
  @IsOptional()
  @IsString()
  deviceName?: string;

  @ApiPropertyOptional({ enum: ['ANDROID', 'IOS', 'WEB'], default: 'WEB' })
  @IsOptional()
  @IsEnum(['ANDROID', 'IOS', 'WEB'])
  platform?: 'ANDROID' | 'IOS' | 'WEB';
}

export class LoginDto {
  @ApiProperty({ example: '01711000001' })
  @IsString()
  phoneNumber!: string;

  @ApiProperty()
  @IsString()
  password!: string;

  @ApiPropertyOptional({ example: 'web-browser-fp-1' })
  @IsOptional()
  @IsString()
  deviceFingerprint?: string;

  @ApiPropertyOptional({ example: 'Chrome on Windows' })
  @IsOptional()
  @IsString()
  deviceName?: string;

  @ApiPropertyOptional({ enum: ['ANDROID', 'IOS', 'WEB'], default: 'WEB' })
  @IsOptional()
  @IsEnum(['ANDROID', 'IOS', 'WEB'])
  platform?: 'ANDROID' | 'IOS' | 'WEB';
}

export class RefreshTokenDto {
  @ApiProperty()
  @IsString()
  refreshToken!: string;
}

export class ResetPasswordDto {
  @ApiProperty()
  @IsString()
  phoneNumber!: string;

  @ApiProperty()
  @IsString()
  @Length(6, 6)
  otp!: string;

  @ApiProperty()
  @IsString()
  @MinLength(8)
  newPassword!: string;
}

export class ChangePinDto {
  @ApiProperty()
  @IsString()
  @Matches(/^\d{5}$/)
  currentPin!: string;

  @ApiProperty()
  @IsString()
  @Matches(/^\d{5}$/)
  newPin!: string;
}

export class ResetPinDto {
  @ApiProperty()
  @IsString()
  @Length(6, 6)
  otp!: string;

  @ApiProperty()
  @IsString()
  password!: string;

  @ApiProperty()
  @IsString()
  @Matches(/^\d{5}$/)
  newPin!: string;
}

export class EnrollBiometricDto {
  @ApiProperty()
  @IsString()
  deviceId!: string;

  @ApiProperty()
  @IsString()
  publicKey!: string;
}
