import { ForbiddenException } from '@nestjs/common';
import { UserType } from 'generated/prisma';
import {
  assertHopitalAccess,
  NOT_YOUR_HOPITAL_RESPONSE,
} from './hopital-access';

const as = (userType: UserType, sub: number) => ({ sub, userType });

describe('assertHopitalAccess', () => {
  it.each([UserType.ADMIN, UserType.SUPERADMIN])(
    'lets %s access any hospital',
    (type) => {
      expect(() => assertHopitalAccess(10, as(type, 1))).not.toThrow();
    },
  );

  it('lets a hospital access its own record', () => {
    expect(() =>
      assertHopitalAccess(10, as(UserType.HOPITAL, 10)),
    ).not.toThrow();
  });

  it('refuses another hospital with the bilingual message', () => {
    try {
      assertHopitalAccess(10, as(UserType.HOPITAL, 99));
      fail('should throw');
    } catch (e) {
      expect(e).toBeInstanceOf(ForbiddenException);
      expect((e as ForbiddenException).getResponse()).toEqual(
        NOT_YOUR_HOPITAL_RESPONSE,
      );
    }
  });

  it.each([UserType.PATIENT, UserType.MEDECIN])('refuses %s', (type) => {
    expect(() => assertHopitalAccess(10, as(type, 5))).toThrow(
      ForbiddenException,
    );
  });

  it('lets a médecin remove only himself', () => {
    const medecin = as(UserType.MEDECIN, 5);
    expect(() => assertHopitalAccess(10, medecin, [5])).not.toThrow();
    expect(() => assertHopitalAccess(10, medecin, [5, 6])).toThrow(
      ForbiddenException,
    );
    expect(() => assertHopitalAccess(10, medecin, [])).toThrow(
      ForbiddenException,
    );
  });

  it('does not let a patient remove himself (only médecins)', () => {
    expect(() => assertHopitalAccess(10, as(UserType.PATIENT, 5), [5])).toThrow(
      ForbiddenException,
    );
  });
});
