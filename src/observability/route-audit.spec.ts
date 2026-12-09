import { JwtService } from '@nestjs/jwt';
import { buildAuditEntry, checkOwnerIds, readAuth } from './route-audit';

const SECRET = 'test-secret-factice';
const sign = (payload: object) =>
  new JwtService().sign(payload, { secret: SECRET });

describe('route-audit', () => {
  describe('readAuth', () => {
    it('returns none without header', () => {
      expect(readAuth(undefined, SECRET)).toEqual({
        auth: 'none',
        sub: null,
        userType: null,
      });
    });

    it('returns valid with sub and userType for a good token', () => {
      const token = sign({ sub: 7, userType: 'PATIENT' });
      expect(readAuth(`Bearer ${token}`, SECRET)).toEqual({
        auth: 'valid',
        sub: 7,
        userType: 'PATIENT',
      });
    });

    it('returns invalid for a token signed with another secret', () => {
      const token = new JwtService().sign({ sub: 7 }, { secret: 'autre' });
      expect(readAuth(`Bearer ${token}`, SECRET).auth).toBe('invalid');
    });

    it('returns unverifiable when no secret is configured', () => {
      expect(readAuth('Bearer abc', undefined).auth).toBe('unverifiable');
    });
  });

  describe('checkOwnerIds', () => {
    it('is n/a without token or without owner field', () => {
      expect(checkOwnerIds(null, { patientId: '1' }, {})).toBe('n/a');
      expect(checkOwnerIds(1, { id: '9' }, { name: 'x' })).toBe('n/a');
    });

    it('detects match and mismatch across params and body', () => {
      expect(checkOwnerIds(5, { patientId: '5' }, { senderId: 5 })).toBe(
        'match',
      );
      expect(checkOwnerIds(5, {}, { patientId: 6 })).toBe('mismatch');
    });
  });

  describe('buildAuditEntry', () => {
    const OLD = process.env.JWT_SECRET;
    afterAll(() => {
      if (OLD === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = OLD;
    });

    it('records the route pattern, never the token or body values', () => {
      process.env.JWT_SECRET = SECRET;
      const token = sign({ sub: 3, userType: 'MEDECIN' });
      const req: any = {
        method: 'POST',
        baseUrl: '/ordonances',
        route: { path: '/:id' },
        params: { id: '42' },
        body: { medecinId: 3, secretNote: 'ne doit pas apparaître' },
        headers: {
          authorization: `Bearer ${token}`,
          'user-agent': 'okhttp/4.9.2',
        },
      };
      const entry = buildAuditEntry(
        req,
        { statusCode: 201 } as any,
        new Date('2026-12-09T10:00:00Z'),
      );

      expect(entry).toEqual({
        ts: '2026-12-09T10:00:00.000Z',
        method: 'POST',
        route: '/ordonances/:id',
        status: 201,
        auth: 'valid',
        userType: 'MEDECIN',
        client: 'other',
        ua: 'okhttp/4.9.2',
        idCheck: 'match',
      });
      expect(JSON.stringify(entry)).not.toContain(token);
      expect(JSON.stringify(entry)).not.toContain('ne doit pas apparaître');
    });
  });
});
