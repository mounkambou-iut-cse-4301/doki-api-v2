// src/auth/dto/staff-login.dto.ts
import { ApiProperty } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

/** Étape 1 : téléphone + mot de passe. Le type de compte est déterminé par l'API. */
export class StaffLoginDto {
  @ApiProperty({ description: 'Numéro de téléphone', example: '+237690000000' })
  @IsNotEmpty()
  @IsString()
  @MaxLength(20)
  phone: string;

  @ApiProperty({ description: 'Mot de passe', example: 'MotDePasse123' })
  @IsNotEmpty()
  @IsString()
  @MaxLength(200)
  password: string;
}

/** Étape 2 : code reçu par email. */
export class VerifyLoginOtpDto {
  @ApiProperty({
    description: "Identifiant du défi renvoyé par l'étape 1",
    example: '6f1c2b8e-3d4a-4f5b-9c7d-1e2f3a4b5c6d',
  })
  @IsUUID()
  challengeId: string;

  @ApiProperty({
    description: 'Code à 6 chiffres reçu par email',
    example: '482913',
  })
  @Matches(/^\d{6}$/, { message: 'otp doit contenir exactement 6 chiffres' })
  otp: string;
}

export class ResendLoginOtpDto {
  @ApiProperty({
    description: "Identifiant du défi renvoyé par l'étape 1",
    example: '6f1c2b8e-3d4a-4f5b-9c7d-1e2f3a4b5c6d',
  })
  @IsUUID()
  challengeId: string;
}
