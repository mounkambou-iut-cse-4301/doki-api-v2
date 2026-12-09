import * as nodemailer from 'nodemailer';
import { EmailService } from './email.service';

jest.mock('nodemailer');

describe('EmailService', () => {
  const sendMail = jest.fn().mockResolvedValue({ response: '250 OK' });
  const verify = jest.fn().mockResolvedValue(true);

  beforeEach(() => {
    jest.clearAllMocks();
    (nodemailer.createTransport as jest.Mock).mockReturnValue({
      sendMail,
      verify,
    });
  });

  const make = (env: Record<string, string | undefined>) =>
    new EmailService({ get: (k: string) => env[k] } as any);

  it('verifies the SMTP certificate by default', async () => {
    await make({ EMAIL: 'x@test.com', EMAIL_PASS: 'factice' }).sendEmail(
      's',
      'm',
      'to@test.com',
    );
    const options = (nodemailer.createTransport as jest.Mock).mock.calls[0][0];
    expect(options.tls.rejectUnauthorized).toBe(true);
  });

  it('only skips the check with SMTP_ALLOW_INVALID_CERT=true', async () => {
    await make({
      EMAIL: 'x@test.com',
      EMAIL_PASS: 'factice',
      SMTP_ALLOW_INVALID_CERT: 'true',
    }).sendEmail('s', 'm', 'to@test.com');
    const options = (nodemailer.createTransport as jest.Mock).mock.calls[0][0];
    expect(options.tls.rejectUnauthorized).toBe(false);
  });

  it('returns true when sent, false when credentials are missing or sending fails', async () => {
    expect(
      await make({ EMAIL: 'x@test.com', EMAIL_PASS: 'factice' }).sendEmail(
        's',
        'm',
        't',
      ),
    ).toBe(true);
    expect(await make({}).sendEmail('s', 'm', 't')).toBe(false);
    sendMail.mockRejectedValueOnce(new Error('SMTP down'));
    expect(
      await make({ EMAIL: 'x@test.com', EMAIL_PASS: 'factice' }).sendEmail(
        's',
        'm',
        't',
      ),
    ).toBe(false);
  });
});
