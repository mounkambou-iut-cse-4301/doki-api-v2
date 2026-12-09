// src/auth/roles.constants.ts
import { UserType } from 'generated/prisma';

export const ROLES_KEY = 'allowedUserTypes';

export const ADMIN_USER_TYPES: UserType[] = [
  UserType.ADMIN,
  UserType.SUPERADMIN,
];

export const FORBIDDEN_ROLE_RESPONSE = {
  message: "Vous n'avez pas les droits pour cette action.",
  messageE: 'You do not have permission for this action.',
};
