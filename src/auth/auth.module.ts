import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { StaffAuthController } from './staff-auth.controller';
import { StaffAuthService } from './staff-auth.service';
import { JwtStrategy } from './jwt.strategy';
import { PrismaService } from 'src/prisma/prisma.service';
import { ActiveAndVerifiedGuard } from './guards/active-verified.guard';
import { EmailService } from 'src/utils/email.service';

@Module({
  imports: [
    ConfigModule,
    PassportModule,
    // Secret lu au démarrage via ConfigService : l'API refuse de démarrer sans JWT_SECRET
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: { expiresIn: '365d' },
      }),
    }),
  ],
  controllers: [AuthController, StaffAuthController],
  providers: [
    AuthService,
    StaffAuthService,
    JwtStrategy,
    PrismaService,
    ActiveAndVerifiedGuard,
    EmailService,
  ],
  exports: [JwtModule],
})
export class AuthModule {}
