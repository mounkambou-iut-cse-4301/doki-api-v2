import { errorDetail } from 'src/common/errors/error-detail';
import { isSuperAdminRoleName, isSuperAdminUser, SUPER_ADMIN_ROLE_NAMES } from 'src/auth/super-admin';

import {
  Injectable,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePatientDto } from './dto/create-patient.dto';
import { UserType } from 'generated/prisma';
import { CreateMedecinDto } from './dto/create-medecin.dto';
import { UpdatePatientDto } from './dto/update-patient.dto';
import { UpdateMedecinDto } from './dto/update-medecin.dto';
import { QueryUserDto } from './dto/query-user.dto';
import * as bcrypt from 'bcryptjs';
import { CreateAdminDto } from './dto/create-admin.dto';
import {
  uploadImageToCloudinary,
  uploadProfileToCloudinary,
} from 'src/utils/cloudinary';

const userSafeSelect = {
  userId: true,
  firstName: true,
  lastName: true,
  sex: true,
  email: true,
  phone: true,
  acceptPrivacy: true,
  city: true,
  address: true,
  addressHosp: true,
  hospitalName: true,
  longitude: true,
  latitude: true,
  profile: true,
  document: true,
  weight: true,
  matricule: true,
  userType: true,
  isBlock: true,
  isVerified: true,
  specialityId: true,
};

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  // Méthode utilitaire pour vérifier l'unicité par type
  private async checkUniqueEmailAndPhone(
    email: string,
    phone: string,
    userType: UserType,
    excludeUserId?: number
  ) {
    // Vérifier l'email pour le même type d'utilisateur
    const emailConflict = await this.prisma.user.findFirst({
      where: {
        email,
        userType,
        NOT: excludeUserId ? { userId: excludeUserId } : undefined,
      },
    });
    
    if (emailConflict) {
      throw new ConflictException({
        message: `Un ${userType === UserType.PATIENT ? 'patient' : 'médecin'} avec l'email '${email}' existe déjà.`,
        messageE: `A ${userType === UserType.PATIENT ? 'patient' : 'doctor'} with email '${email}' already exists.`,
      });
    }

    // Vérifier le téléphone pour le même type d'utilisateur
    const phoneConflict = await this.prisma.user.findFirst({
      where: {
        phone,
        userType,
        NOT: excludeUserId ? { userId: excludeUserId } : undefined,
      },
    });
    
    if (phoneConflict) {
      throw new ConflictException({
        message: `Un ${userType === UserType.PATIENT ? 'patient' : 'médecin'} avec le téléphone '${phone}' existe déjà.`,
        messageE: `A ${userType === UserType.PATIENT ? 'patient' : 'doctor'} with phone '${phone}' already exists.`,
      });
    }
  }

  private async uploadDocumentIfNeeded(
  document: string | undefined,
  medecinName: string,
): Promise<string | undefined> {
  if (!document) return undefined;

  if (/^https?:\/\//i.test(document)) {
    return document;
  }

  try {
    return await uploadImageToCloudinary(
      document,
      `medecins/documents/${medecinName.replace(/\s/g, '_')}`,
    );
  } catch (error) {
    throw new BadRequestException({
      message: `Erreur lors de l'upload du document: ${errorDetail(error)}`,
      messageE: `Error uploading document: ${errorDetail(error, 'en')}`,
    });
  }
}

  // 1. SIGNUP PATIENT
  async signupPatient(dto: CreatePatientDto) {
    try {
      // Vérifier l'unicité pour le type PATIENT
      await this.checkUniqueEmailAndPhone(dto.email, dto.phone, UserType.PATIENT);

      const hashedPassword = await bcrypt.hash(dto.password, 10);

      return this.prisma.user.create({
        data: {
          ...dto,
          password: hashedPassword,
          userType: UserType.PATIENT,
          isVerified:true
        },
      });
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      throw new BadRequestException({
        message: `Erreur création patient : ${errorDetail(error)}`,
        messageE: `Error creating patient: ${errorDetail(error, 'en')}`,
      });
    }
  }

  // 2. SIGNUP MEDECIN
async signupMedecin(dto: CreateMedecinDto) {
  try {
    await this.checkUniqueEmailAndPhone(dto.email, dto.phone, UserType.MEDECIN);

    if (dto.specialityId) {
      const speciality = await this.prisma.speciality.findUnique({
        where: { specialityId: dto.specialityId },
      });

      if (!speciality) {
        throw new BadRequestException({
          message: `La spécialité avec l'ID ${dto.specialityId} n'existe pas.`,
          messageE: `Speciality with ID ${dto.specialityId} does not exist.`,
        });
      }
    }

    const hashedPassword = await bcrypt.hash(dto.password, 10);
    const documentUrl = await this.uploadDocumentIfNeeded(
      dto.document,
      `${dto.firstName}_${dto.lastName}`,
    );

    return this.prisma.user.create({
      data: {
        ...dto,
        password: hashedPassword,
        document: documentUrl,
        userType: UserType.MEDECIN,
      },
      select: userSafeSelect,
    });
  } catch (error) {
    if (error instanceof ConflictException || error instanceof BadRequestException) {
      throw error;
    }

    throw new BadRequestException({
      message: `Erreur création médecin : ${errorDetail(error)}`,
      messageE: `Error creating doctor: ${errorDetail(error, 'en')}`,
    });
  }
}

  // 3. EDIT PATIENT
  async updatePatient(id: number, dto: UpdatePatientDto) {
    try {
      const user = await this.prisma.user.findUnique({ where: { userId: id } });
      if (!user || user.userType !== UserType.PATIENT) {
        throw new NotFoundException({
          message: `Patient d'ID ${id} introuvable.`,
          messageE: `Patient with ID ${id} not found.`,
        });
      }

      // Vérifier l'unicité pour le type PATIENT (en excluant l'utilisateur actuel)
      if (dto.email || dto.phone) {
        await this.checkUniqueEmailAndPhone(
          dto.email || user.email,
          dto.phone || user.phone,
          UserType.PATIENT,
          id
        );
      }

      const { profile, ...data } = dto;
      const profileUrl = await uploadProfileToCloudinary(
        profile,
        `patients/profiles/${id}`,
      );
      return this.prisma.user.update({
        where: { userId: id },
        data: {
          ...data,
          ...(profileUrl !== undefined ? { profile: profileUrl } : {}),
        },
      });
    } catch (error) {
      if (error instanceof NotFoundException || error instanceof ConflictException) throw error;
      throw new BadRequestException({
        message: `Erreur mise à jour patient : ${errorDetail(error)}`,
        messageE: `Error updating patient: ${errorDetail(error, 'en')}`,
      });
    }
  }

  // 4. EDIT MEDECIN
  async updateMedecin(id: number, dto: UpdateMedecinDto) {
    try {
      const user = await this.prisma.user.findUnique({ where: { userId: id } });
      if (!user || user.userType !== UserType.MEDECIN) {
        throw new NotFoundException({
          message: `Médecin d'ID ${id} introuvable.`,
          messageE: `Doctor with ID ${id} not found.`,
        });
      }

      // Vérifier l'unicité pour le type MEDECIN (en excluant l'utilisateur actuel)
      if (dto.email || dto.phone) {
        await this.checkUniqueEmailAndPhone(
          dto.email || user.email,
          dto.phone || user.phone,
          UserType.MEDECIN,
          id
        );
      }

      const { profile, ...data } = dto;
      const profileUrl = await uploadProfileToCloudinary(
        profile,
        `medecins/profiles/${id}`,
      );
      return this.prisma.user.update({
        where: { userId: id },
        data: {
          ...data,
          ...(profileUrl !== undefined ? { profile: profileUrl } : {}),
        },
      });
    } catch (error) {
      if (error instanceof NotFoundException || error instanceof ConflictException) throw error;
      throw new BadRequestException({
        message: `Erreur mise à jour médecin : ${(error as Error).message}`,
        messageE: `Error updating doctor: ${(error as Error).message}`,
      });
    }
  }

// async findAll(query: QueryUserDto) {
//   try {
//     const page: number = query.page != null ? Number(query.page) : 1;
//     const limit: number = query.limit != null ? Number(query.limit) : 10;

//     if (page < 1 || limit < 1) {
//       throw new BadRequestException({
//         message: 'Page et limit doivent être >= 1',
//         messageE: 'Page and limit must be >= 1',
//       });
//     }

//     const skip = (page - 1) * limit;

//     const q = (query.q && query.q.trim())
//       ? query.q.trim()
//       : (query.name && query.name.trim())
//         ? query.name.trim()
//         : undefined;

//     const where: any = {};

//     if (q) {
//       where.OR = [
//         { firstName: { contains: q } },
//         { lastName: { contains: q } },
//         { email: { contains: q } },
//         { phone: { contains: q } },
//       ];
//     }

//     if (query.userType) {
//       where.userType = query.userType;
//     }

//     const parsedIsBlock = this.parseQueryBoolean(query.isBlock);
//     if (parsedIsBlock !== undefined) {
//       where.isBlock = parsedIsBlock;
//     }

//     if (query.specialityId != null) {
//       where.specialityId = Number(query.specialityId);
//     }

//     const parsedIsVerified = this.parseQueryBoolean(query.isVerified);
//     if (parsedIsVerified !== undefined) {
//       where.isVerified = parsedIsVerified;
//     }

//     // console.log('RAW QUERY DTO =', query);
//     // console.log('PARSED FILTERS =', {
//     //   rawIsBlock: query.isBlock,
//     //   parsedIsBlock,
//     //   rawIsVerified: query.isVerified,
//     //   parsedIsVerified,
//     //   where,
//     // });

//     const [items, total] = await this.prisma.$transaction([
//       this.prisma.user.findMany({
//         where,
//         include: {
//           speciality: true,
//           plannings: {
//             take: 1,
//             orderBy: { createdAt: 'desc' },
//           },
//           soldes: {
//             take: 1,
//             orderBy: { updatedAt: 'desc' },
//           },
//           feedbacksMed: {
//             take: 3,
//             orderBy: { createdAt: 'desc' },
//           },
//           feedbacksPat: {
//             take: 3,
//             orderBy: { createdAt: 'desc' },
//           },
//         },
//         skip,
//         take: limit,
//         orderBy: { firstName: 'asc' },
//       }),
//       this.prisma.user.count({ where }),
//     ]);

//     const medecinIds = items
//       .filter((u) => u.userType === UserType.MEDECIN)
//       .map((u) => u.userId);

//     let ratingMap = new Map<number, { average: number; count: number }>();

//     if (medecinIds.length) {
//       const rows = await this.prisma.feedback.groupBy({
//         by: ['medecinId'],
//         where: { medecinId: { in: medecinIds } },
//         _avg: { note: true },
//         _count: { _all: true },
//       });

//       ratingMap = new Map(
//         rows.map((r) => [
//           r.medecinId,
//           {
//             average: r._avg.note ?? 0,
//             count: r._count._all,
//           },
//         ]),
//       );
//     }

//     const items1 = await Promise.all(
//       items.map(async (user) => {
//         const feedbacksMedWithPatients = await Promise.all(
//           user.feedbacksMed.map(async (feedback) => {
//             const patient = await this.prisma.user.findUnique({
//               where: { userId: feedback.patientId },
//               select: {
//                 userId: true,
//                 firstName: true,
//                 lastName: true,
//                 profile: true,
//               },
//             });

//             return {
//               ...feedback,
//               patient: patient || null,
//             };
//           }),
//         );

//         const feedbacksPatWithMedecins = await Promise.all(
//           user.feedbacksPat.map(async (feedback) => {
//             const medecin = await this.prisma.user.findUnique({
//               where: { userId: feedback.medecinId },
//               select: {
//                 userId: true,
//                 firstName: true,
//                 lastName: true,
//                 profile: true,
//               },
//             });

//             return {
//               ...feedback,
//               medecin: medecin || null,
//             };
//           }),
//         );

//         const {
//           password,
//           plannings,
//           soldes,
//           feedbacksMed,
//           feedbacksPat,
//           ...safe
//         } = user;

//         return {
//           ...safe,
//           planning: plannings?.[0] ?? null,
//           solde: soldes?.[0] ?? null,
//           feedbackRating:
//             safe.userType === UserType.MEDECIN
//               ? ratingMap.get(safe.userId) ?? { average: 0, count: 0 }
//               : null,
//           lastFeedbacks:
//             safe.userType === UserType.MEDECIN
//               ? feedbacksMedWithPatients
//               : feedbacksPatWithMedecins,
//         };
//       }),
//     );

//     return {
//       items1,
//       meta: {
//         total,
//         page,
//         limit,
//         lastPage: Math.ceil(total / limit),
//       },
//     };
//   } catch (error) {
//     if (error instanceof BadRequestException) throw error;

//     const message = error instanceof Error ? error.message : String(error);

//     throw new BadRequestException({
//       message: `Erreur récupération : ${message}`,
//       messageE: `Error fetching users: ${message}`,
//     });
//   }
// }

// 5. GET ALL USERS AVEC FILTRES & PAGINATION (Tri par note uniquement si spécialité filtrée)
async findAll(query: QueryUserDto) {
  try {
    const page: number = query.page != null ? Number(query.page) : 1;
    const limit: number = query.limit != null ? Number(query.limit) : 10;

    if (page < 1 || limit < 1) {
      throw new BadRequestException({
        message: 'Page et limit doivent être >= 1',
        messageE: 'Page and limit must be >= 1',
      });
    }

    const skip = (page - 1) * limit;

    const q = (query.q && query.q.trim())
      ? query.q.trim()
      : (query.name && query.name.trim())
        ? query.name.trim()
        : undefined;

    const where: any = {};

    if (q) {
      where.OR = [
        { firstName: { contains: q } },
        { lastName: { contains: q } },
        { email: { contains: q } },
        { phone: { contains: q } },
      ];
    }

    if (query.userType) {
      where.userType = query.userType;
    }

    const parsedIsBlock = this.parseQueryBoolean(query.isBlock);
    if (parsedIsBlock !== undefined) {
      where.isBlock = parsedIsBlock;
    }

    const hasSpecialityFilter = query.specialityId != null;
    if (hasSpecialityFilter) {
      where.specialityId = Number(query.specialityId);
    }

    const parsedIsVerified = this.parseQueryBoolean(query.isVerified);
    if (parsedIsVerified !== undefined) {
      where.isVerified = parsedIsVerified;
    }

    // Récupérer d'abord tous les utilisateurs (sans pagination pour le calcul des notes si nécessaire)
    const [allItems, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        include: {
          speciality: true,
          plannings: {
            take: 1,
            orderBy: { createdAt: 'desc' },
          },
          soldes: {
            take: 1,
            orderBy: { updatedAt: 'desc' },
          },
          feedbacksMed: {
            take: 3,
            orderBy: { createdAt: 'desc' },
          },
          feedbacksPat: {
            take: 3,
            orderBy: { createdAt: 'desc' },
          },
        },
        orderBy: { firstName: 'asc' },
      }),
      this.prisma.user.count({ where }),
    ]);

    const medecinIds = allItems
      .filter((u) => u.userType === UserType.MEDECIN)
      .map((u) => u.userId);

    let ratingMap = new Map<number, { average: number; count: number }>();

    if (medecinIds.length) {
      const rows = await this.prisma.feedback.groupBy({
        by: ['medecinId'],
        where: { medecinId: { in: medecinIds } },
        _avg: { note: true },
        _count: { _all: true },
      });

      ratingMap = new Map(
        rows.map((r) => [
          r.medecinId,
          {
            average: r._avg.note ?? 0,
            count: r._count._all,
          },
        ]),
      );
    }

    // Ajouter la note à chaque item
    const itemsWithRatings = allItems.map((user) => {
      let averageNote = 0;
      if (user.userType === UserType.MEDECIN) {
        const rating = ratingMap.get(user.userId);
        averageNote = rating?.average ?? 0;
      }
      return { ...user, averageNote };
    });

    // Appliquer le tri uniquement si un filtre spécialité est présent
    let sortedItems = itemsWithRatings;
    if (hasSpecialityFilter) {
      // Trier les médecins par note décroissante (les mieux notés en premier)
      sortedItems = itemsWithRatings.sort((a, b) => {
        // Si les deux sont médecins, trier par note décroissante
        if (a.userType === UserType.MEDECIN && b.userType === UserType.MEDECIN) {
          return b.averageNote - a.averageNote;
        }
        // Si a est médecin et b ne l'est pas, a passe devant
        if (a.userType === UserType.MEDECIN && b.userType !== UserType.MEDECIN) {
          return -1;
        }
        // Si b est médecin et a ne l'est pas, b passe devant
        if (a.userType !== UserType.MEDECIN && b.userType === UserType.MEDECIN) {
          return 1;
        }
        // Sinon, garder l'ordre alphabétique par prénom
        return a.firstName.localeCompare(b.firstName);
      });
    }

    // Appliquer la pagination après le tri
    const paginatedItems = sortedItems.slice(skip, skip + limit);

    // Enrichir les items avec les données des feedbacks
    const items1 = await Promise.all(
      paginatedItems.map(async (user) => {
        const feedbacksMedWithPatients = await Promise.all(
          user.feedbacksMed.map(async (feedback) => {
            const patient = await this.prisma.user.findUnique({
              where: { userId: feedback.patientId },
              select: {
                userId: true,
                firstName: true,
                lastName: true,
                profile: true,
              },
            });

            return {
              ...feedback,
              patient: patient || null,
            };
          }),
        );

        const feedbacksPatWithMedecins = await Promise.all(
          user.feedbacksPat.map(async (feedback) => {
            const medecin = await this.prisma.user.findUnique({
              where: { userId: feedback.medecinId },
              select: {
                userId: true,
                firstName: true,
                lastName: true,
                profile: true,
              },
            });

            return {
              ...feedback,
              medecin: medecin || null,
            };
          }),
        );

        const {
          password,
          plannings,
          soldes,
          feedbacksMed,
          feedbacksPat,
          averageNote,
          ...safe
        } = user;

        return {
          ...safe,
          planning: plannings?.[0] ?? null,
          solde: soldes?.[0] ?? null,
          averageNote: hasSpecialityFilter ? averageNote : undefined, // Ne renvoyer la note que si filtre spécialité
          feedbackRating:
            safe.userType === UserType.MEDECIN
              ? ratingMap.get(safe.userId) ?? { average: 0, count: 0 }
              : null,
          lastFeedbacks:
            safe.userType === UserType.MEDECIN
              ? feedbacksMedWithPatients
              : feedbacksPatWithMedecins,
        };
      }),
    );

    return {
      items1,
      meta: {
        total,
        page,
        limit,
        lastPage: Math.ceil(total / limit),
        sortedByRating: hasSpecialityFilter, // Indiquer si le tri par note a été appliqué
      },
    };
  } catch (error) {
    if (error instanceof BadRequestException) throw error;

    throw new BadRequestException({
      message: `Erreur récupération : ${errorDetail(error)}`,
      messageE: `Error fetching users: ${errorDetail(error, 'en')}`,
    });
  }
}

private parseQueryBoolean(value?: string): boolean | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  const normalized = String(value).trim().toLowerCase();

  if (normalized === 'true' || normalized === '1') {
    return true;
  }

  if (normalized === 'false' || normalized === '0') {
    return false;
  }

  return undefined;
}

// 6. GET ONE USER BY ID AVEC RELATIONS (Version simplifiée sans relations problématiques)
async findOne(id: number) {
  try {
    const user = await this.prisma.user.findUnique({
      where: { userId: id },
      include: {
        speciality: true,
        favoritesMed: true,
        favoritesPat: true,
        roles: { include: { role: true } },
        plannings: { take: 1, orderBy: { createdAt: 'desc' } },
        soldes: { take: 1, orderBy: { updatedAt: 'desc' } },
        // Ne pas inclure les feedbacks avec leurs relations pour éviter les erreurs
        feedbacksMed: {
          take: 3,
          orderBy: { createdAt: 'desc' },
        },
        feedbacksPat: {
          take: 3,
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!user) {
      throw new NotFoundException({
        message: `Utilisateur d'ID ${id} introuvable.`,
        messageE: `User with ID ${id} not found.`,
      });
    }

    // Récupérer les informations patient/medecin séparément pour les feedbacks
    const feedbacksMedWithPatients = await Promise.all(
      user.feedbacksMed.map(async (feedback) => {
        const patient = await this.prisma.user.findUnique({
          where: { userId: feedback.patientId },
          select: { userId: true, firstName: true, lastName: true, profile: true }
        });
        return {
          ...feedback,
          patient: patient || null
        };
      })
    );

    const feedbacksPatWithMedecins = await Promise.all(
      user.feedbacksPat.map(async (feedback) => {
        const medecin = await this.prisma.user.findUnique({
          where: { userId: feedback.medecinId },
          select: { userId: true, firstName: true, lastName: true, profile: true }
        });
        return {
          ...feedback,
          medecin: medecin || null
        };
      })
    );

    // Calculer la note moyenne pour le médecin
    let feedbackRating: { average: number; count: number } | null = null;
    if (user.userType === UserType.MEDECIN) {
      const agg = await this.prisma.feedback.aggregate({
        where: { medecinId: id },
        _avg: { note: true },
        _count: { _all: true },
      });
      feedbackRating = {
        average: agg._avg.note ?? 0,
        count: agg._count._all,
      };
    }

    const {
      password,
      plannings,
      soldes,
      feedbacksMed,
      feedbacksPat,
      ...user1
    } = user;

    return {
      ...user1,
      planning: plannings?.[0] ?? null,
      solde: soldes?.[0] ?? null,
      feedbackRating,
      lastFeedbacks: user.userType === UserType.MEDECIN 
        ? feedbacksMedWithPatients 
        : feedbacksPatWithMedecins,
    };
  } catch (error) {
    if (error instanceof NotFoundException) throw error;
    throw new BadRequestException({
      message: `Erreur récupération : ${errorDetail(error)}`,
      messageE: `Error fetching user: ${errorDetail(error, 'en')}`,
    });
  }
}
  // 7. SIGNUP ADMIN
  async signupAdmin(dto: CreateAdminDto, requesterId: number) {
    try {
      // Anti-escalade : seul un super admin crée un SUPERADMIN ou donne un rôle super admin
      const requestedSuperRole = dto.roleIds?.length
        ? await this.prisma.role.findFirst({
            where: {
              roleId: { in: dto.roleIds },
              name: { in: SUPER_ADMIN_ROLE_NAMES },
            },
          })
        : null;
      if (
        (dto.isSuperAdmin || requestedSuperRole) &&
        !(await isSuperAdminUser(this.prisma, requesterId))
      ) {
        throw new ForbiddenException({
        message: 'Seul un super administrateur peut créer un super administrateur ou attribuer ce rôle.',
        messageE: 'Only a super admin can create a super admin or grant this role.',
      });
      }

      const userType = dto.isSuperAdmin ? UserType.SUPERADMIN : UserType.ADMIN;
      
      // Vérifier l'unicité pour le type ADMIN/SUPERADMIN
      await this.checkUniqueEmailAndPhone(dto.email, dto.phone, userType);

      const hashedPassword = await bcrypt.hash(dto.password, 10);

      const admin = await this.prisma.user.create({
        data: {
          firstName: dto.firstName,
          lastName: dto.lastName,
          sex: dto.sex,
          email: dto.email,
          phone: dto.phone,
          password: hashedPassword,
          userType,
          acceptPrivacy: true,
        },
      });

      if (dto.roleIds?.length) {
        const roles = await this.prisma.role.findMany({
          where: { roleId: { in: dto.roleIds } },
        });

        const validRoleIds = roles.map(r => r.roleId);
        const data = validRoleIds.map(roleId => ({
          userId: admin.userId,
          roleId,
        }));

        if (data.length) {
          await this.prisma.userRole.createMany({
            data,
            skipDuplicates: true,
          });
        }
      }

      return this.findOne(admin.userId);
    } catch (error) {
      if (error instanceof ConflictException || error instanceof ForbiddenException) throw error;
      throw new BadRequestException({
        message: `Erreur création administrateur : ${errorDetail(error)}`,
        messageE: `Error creating admin: ${errorDetail(error, 'en')}`,
      });
    }
  }

  // 8. AJOUTER UN RÔLE À UN ADMIN
  async addRoleToAdmin(userId: number, roleId: number, requesterId: number) {
    const user = await this.prisma.user.findUnique({ where: { userId } });
    if (!user || (user.userType !== UserType.ADMIN && user.userType !== UserType.SUPERADMIN)) {
      throw new BadRequestException({
        message: `L'utilisateur ${userId} n'est pas un administrateur.`,
        messageE: `User ${userId} is not an admin.`,
      });
    }

    const role = await this.prisma.role.findUnique({ where: { roleId } });
    if (!role) {
      throw new NotFoundException({
        message: `Rôle d'ID ${roleId} introuvable.`,
        messageE: `Role with ID ${roleId} not found.`,
      });
    }

    if (isSuperAdminRoleName(role.name) && !(await isSuperAdminUser(this.prisma, requesterId))) {
      throw new ForbiddenException({
        message: 'Seul un super administrateur peut créer un super administrateur ou attribuer ce rôle.',
        messageE: 'Only a super admin can create a super admin or grant this role.',
      });
    }

    await this.prisma.userRole.upsert({
      where: {
        userId_roleId: {
          userId,
          roleId,
        },
      },
      update: {},
      create: {
        userId,
        roleId,
      },
    });

    return { message: 'Rôle attribué.', userId, roleId };
  }

  // 9. RETIRER UN RÔLE À UN ADMIN
  async removeRoleFromAdmin(userId: number, roleId: number, requesterId: number) {
    const role = await this.prisma.role.findUnique({ where: { roleId } });
    if (!role) {
      throw new NotFoundException({
        message: `Rôle d'ID ${roleId} introuvable.`,
        messageE: `Role with ID ${roleId} not found.`,
      });
    }

    if (isSuperAdminRoleName(role.name) && !(await isSuperAdminUser(this.prisma, requesterId))) {
      throw new ForbiddenException({
        message: 'Seul un super administrateur peut créer un super administrateur ou attribuer ce rôle.',
        messageE: 'Only a super admin can create a super admin or grant this role.',
      });
    }

    await this.prisma.userRole.delete({
      where: {
        userId_roleId: {
          userId,
          roleId,
        },
      },
    });

    return { message: 'Rôle retiré.', userId, roleId };
  }
}
