// src/auth/super-admin.ts
import { UserType } from 'generated/prisma';
import { PrismaService } from 'src/prisma/prisma.service';

// Même définition que AuthService.login : un super admin est désigné par ce nom de rôle.
export const SUPER_ADMIN_ROLE_NAMES = ['SUPER ADMIN', 'SUPERADMIN'];

export function isSuperAdminRoleName(name: string | null | undefined): boolean {
  return !!name && SUPER_ADMIN_ROLE_NAMES.includes(name.trim().toUpperCase());
}

/** Vrai si l'utilisateur est SUPERADMIN (userType) ou porte un rôle super admin. */
export async function isSuperAdminUser(
  prisma: PrismaService,
  userId: number,
): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { userId },
    select: {
      userType: true,
      roles: { select: { role: { select: { name: true } } } },
    },
  });
  if (!user) return false;
  if (user.userType === UserType.SUPERADMIN) return true;
  return user.roles.some((ur) => isSuperAdminRoleName(ur.role?.name));
}
