import { Logger, NotFoundException } from '@nestjs/common';
import { errorDetail } from './error-detail';

describe('errorDetail', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('keeps the message of an intentional Nest exception (contract unchanged)', () => {
    const e = new NotFoundException({
      message: 'Spécialité introuvable.',
      messageE: 'Speciality not found.',
    });
    expect(errorDetail(e)).toBe('Spécialité introuvable.');
  });

  it('hides internal errors from the client and logs them once', () => {
    const e = new Error(
      'Invalid `prisma.user.create()` invocation: secret détail',
    );
    expect(errorDetail(e)).toBe('erreur interne');
    expect(errorDetail(e, 'en')).toBe('internal error');
    expect(Logger.prototype.error).toHaveBeenCalledTimes(1);
  });

  it('handles non-Error values', () => {
    expect(errorDetail('boom')).toBe('erreur interne');
  });
});
