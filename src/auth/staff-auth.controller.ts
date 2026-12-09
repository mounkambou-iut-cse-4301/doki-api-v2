// src/auth/staff-auth.controller.ts
import { Body, Controller, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { LoginScope } from 'generated/prisma';
import { AuthThrottle } from 'src/security/throttling';
import { StaffAuthService } from './staff-auth.service';
import {
  ResendLoginOtpDto,
  StaffLoginDto,
  VerifyLoginOtpDto,
} from './dto/staff-login.dto';
import {
  ApiStaffLogin,
  ApiStaffResendOtp,
  ApiStaffVerifyOtp,
} from './decorators/api-staff-auth.decorator';

@ApiTags('auth (admin / hôpital)')
@AuthThrottle()
@Controller('auth')
export class StaffAuthController {
  constructor(private readonly staffAuth: StaffAuthService) {}

  @Post('admin/login')
  @ApiStaffLogin('admin')
  adminLogin(@Body() dto: StaffLoginDto) {
    return this.staffAuth.login(LoginScope.ADMIN, dto);
  }

  @Post('admin/verify-otp')
  @ApiStaffVerifyOtp('admin')
  adminVerify(@Body() dto: VerifyLoginOtpDto) {
    return this.staffAuth.verify(LoginScope.ADMIN, dto);
  }

  @Post('admin/resend-otp')
  @ApiStaffResendOtp('admin')
  adminResend(@Body() dto: ResendLoginOtpDto) {
    return this.staffAuth.resend(LoginScope.ADMIN, dto);
  }

  @Post('hopital/login')
  @ApiStaffLogin('hopital')
  hopitalLogin(@Body() dto: StaffLoginDto) {
    return this.staffAuth.login(LoginScope.HOPITAL, dto);
  }

  @Post('hopital/verify-otp')
  @ApiStaffVerifyOtp('hopital')
  hopitalVerify(@Body() dto: VerifyLoginOtpDto) {
    return this.staffAuth.verify(LoginScope.HOPITAL, dto);
  }

  @Post('hopital/resend-otp')
  @ApiStaffResendOtp('hopital')
  hopitalResend(@Body() dto: ResendLoginOtpDto) {
    return this.staffAuth.resend(LoginScope.HOPITAL, dto);
  }
}
