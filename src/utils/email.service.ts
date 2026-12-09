import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  constructor(private readonly config: ConfigService) {}

  /** Renvoie true si l'email est parti, false sinon (les erreurs sont journalisées, jamais levées). */
  async sendEmail(
    subject: string,
    message: string,
    toEmail: string,
  ): Promise<boolean> {
    const user = this.config.get<string>('EMAIL');
    const pass = this.config.get<string>('EMAIL_PASS');

    if (!user || !pass) {
      this.logger.error('⚠️ Email credentials missing');
      return false;
    }

    const transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      auth: { user, pass },
      tls: {
        servername: 'smtp.gmail.com',
        // Certificat du serveur SMTP vérifié (codes OTP envoyés par email).
        // Repli d'urgence uniquement : SMTP_ALLOW_INVALID_CERT=true
        rejectUnauthorized: this.config.get<string>('SMTP_ALLOW_INVALID_CERT') !== 'true',
      },
    });

    try {
      await transporter.verify();
      const info = await transporter.sendMail({
        from: `"No-reply Dokita" <${user}>`,
        replyTo: 'no-reply@dokita.com',
        to: toEmail,
        subject,
        text: message,
      });
      this.logger.log(`✅ Email sent: ${info.response}`);
      return true;
    } catch (err) {
      this.logger.error('❌ Email send failed', err);
      return false;
    }
  }
}
