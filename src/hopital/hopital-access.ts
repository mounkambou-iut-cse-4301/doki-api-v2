import { ForbiddenException } from '@nestjs/common';
import { UserType } from 'generated/prisma';
import { ADMIN_USER_TYPES } from 'src/auth/roles.constants';

export interface HopitalRequester {
  sub: number;
  userType: UserType;
}

export const NOT_YOUR_HOPITAL_RESPONSE = {
  message: "Vous n'avez pas accès à cet hôpital.",
  messageE: 'You do not have access to this hospital.',
};

/**
 * Un admin accède à tous les hôpitaux ; un hôpital, seulement au sien (id = userId du token).
 * `medecinIds` : un médecin peut se retirer lui-même d'un hôpital, et rien d'autre.
 */
export function assertHopitalAccess(
  hopitalId: number,
  requester: HopitalRequester,
  medecinIds?: number[],
): void {
  if ((ADMIN_USER_TYPES as readonly UserType[]).includes(requester.userType)) {
    return;
  }
  if (requester.userType === UserType.HOPITAL && requester.sub === hopitalId) {
    return;
  }
  const removesOnlySelf =
    requester.userType === UserType.MEDECIN &&
    medecinIds !== undefined &&
    medecinIds.length > 0 &&
    medecinIds.every((id) => id === requester.sub);
  if (removesOnlySelf) return;
  throw new ForbiddenException(NOT_YOUR_HOPITAL_RESPONSE);
}
