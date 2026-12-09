import { Body, Controller, Delete, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { AuthUserContext, CurrentUser, Public } from '../../common/auth/auth.decorators';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import {
  ChangePinDto,
  EnrollBiometricDto,
  LoginDto,
  RefreshTokenDto,
  RequestOtpDto,
  ResetPasswordDto,
  ResetPinDto,
  VerifyRegisterDto,
} from './auth.dto';
import { AuthService } from './auth.service';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('register/request-otp')
  requestOtp(@Body() dto: RequestOtpDto) {
    return this.auth.requestOtp(dto);
  }

  @Public()
  @Post('register/verify')
  verifyRegister(@Body() dto: VerifyRegisterDto, @Req() req: Request) {
    return this.auth.verifyRegister(dto, req.ip, req.headers['user-agent']);
  }

  @Public()
  @Post('login')
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.auth.login(dto, req.ip, req.headers['user-agent']);
  }

  @Public()
  @Post('refresh')
  refresh(@Body() dto: RefreshTokenDto, @Req() req: Request) {
    return this.auth.refreshTokens(dto.refreshToken, req.ip, req.headers['user-agent']);
  }

  @Public()
  @Post('password/reset')
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('logout')
  logout(@CurrentUser() user: AuthUserContext) {
    return this.auth.logout(user.userId, user.sessionId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('sessions')
  getSessionsAndActivity(@CurrentUser() user: AuthUserContext) {
    return this.auth.listSessionsAndActivity(user.userId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('sessions/:sessionId/revoke')
  revokeSession(@CurrentUser() user: AuthUserContext, @Param('sessionId') sessionId: string) {
    return this.auth.revokeSession(user.userId, sessionId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('devices/:deviceId/trust')
  trustDevice(@CurrentUser() user: AuthUserContext, @Param('deviceId') deviceId: string) {
    return this.auth.trustDevice(user.userId, deviceId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Delete('devices/:deviceId')
  revokeDevice(@CurrentUser() user: AuthUserContext, @Param('deviceId') deviceId: string) {
    return this.auth.revokeDevice(user.userId, deviceId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('pin/change')
  changePin(@CurrentUser() user: AuthUserContext, @Body() dto: ChangePinDto) {
    return this.auth.changePin(user.userId, dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('pin/reset')
  resetPin(@CurrentUser() user: AuthUserContext, @Body() dto: ResetPinDto) {
    return this.auth.resetPin(user.userId, user.phoneNumber, dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('biometric/enroll')
  enrollBiometric(@CurrentUser() user: AuthUserContext, @Body() dto: EnrollBiometricDto) {
    return this.auth.enrollBiometric(user.userId, dto);
  }
}
