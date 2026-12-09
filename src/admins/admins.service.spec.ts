import { Test, TestingModule } from '@nestjs/testing';
import { AdminsService } from './admins.service';
import { PrismaService } from '../prisma/prisma.service';
import { ForbiddenException } from '@nestjs/common';
import { UserType } from 'generated/prisma';

describe('AdminsService', () => {
  let service: AdminsService;
  let prisma: Record<string, any>;

  beforeEach(async () => {
    prisma = {
      user: { count: jest.fn(), findUnique: jest.fn(), findMany: jest.fn(), update: jest.fn() },
      reservation: { groupBy: jest.fn(), count: jest.fn() },
      retrait: { count: jest.fn(), aggregate: jest.fn() },
      transaction: { aggregate: jest.fn(), findMany: jest.fn(), count: jest.fn(), findUnique: jest.fn(), groupBy: jest.fn() },
      feedback: { aggregate: jest.fn(), groupBy: jest.fn() },
      ordonance: { count: jest.fn() },
      soldeMedecin: { findFirst: jest.fn() },
      publicite: { count: jest.fn() },
      medecinHopital: { findUnique: jest.fn() },
      $transaction: jest.fn((fns: any[]) => Promise.all(fns)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [AdminsService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get(AdminsService);
  });

  describe('overview', () => {
    it('should return overview stats', async () => {
      prisma.user.count.mockResolvedValue(100);
      prisma.reservation.groupBy.mockResolvedValue([]);
      prisma.transaction.groupBy.mockResolvedValue([]);
      prisma.transaction.aggregate.mockResolvedValue({ _sum: { amount: 50000 } });
      const result = await service.overview();
      expect(result).toBeDefined();
      expect(result).toHaveProperty('totals');
    });
  });

  describe('topDoctors', () => {
    it('should return top doctors', async () => {
      prisma.feedback.groupBy.mockResolvedValue([]);
      prisma.user.findMany.mockResolvedValue([]);
      const result = await service.topDoctors();
      expect(result).toBeDefined();
    });
  });

  describe('revenueLast5Months', () => {
    it('should return revenue data', async () => {
      prisma.transaction.aggregate.mockResolvedValue({ _sum: { amount: 10000 } });
      const result = await service.revenueLast5Months();
      expect(result).toBeDefined();
    });
  });

  describe('verifyUser', () => {
    it('should throw if user not found', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(service.verifyUser(999)).rejects.toThrow();
    });
    it('should verify user', async () => {
      prisma.user.findUnique.mockResolvedValue({ userId: 1, isVerified: false });
      prisma.user.update.mockResolvedValue({ userId: 1, isVerified: true });
      const result = await service.verifyUser(1);
      expect(result).toBeDefined();
    });
  });

  describe('hospital may only manage its own médecins', () => {
    const hopital = { sub: 7, userType: UserType.HOPITAL };
    const medecin = { userId: 3, userType: UserType.MEDECIN, isBlock: false };

    it.each(['verifyUser', 'toggleBlockUser'] as const)(
      '%s: 403 for a médecin not affiliated with the hospital',
      async (method) => {
        prisma.user.findUnique.mockResolvedValue(medecin);
        prisma.medecinHopital.findUnique.mockResolvedValue(null);
        await expect(service[method](3, hopital)).rejects.toThrow(ForbiddenException);
        expect(prisma.medecinHopital.findUnique).toHaveBeenCalledWith({
          where: { medecinId_hopitalId: { medecinId: 3, hopitalId: 7 } },
        });
        expect(prisma.user.update).not.toHaveBeenCalled();
      },
    );

    it.each(['verifyUser', 'toggleBlockUser'] as const)(
      '%s: 403 for a patient, even without affiliation lookup',
      async (method) => {
        prisma.user.findUnique.mockResolvedValue({ userId: 4, userType: UserType.PATIENT });
        await expect(service[method](4, hopital)).rejects.toThrow(ForbiddenException);
        expect(prisma.medecinHopital.findUnique).not.toHaveBeenCalled();
        expect(prisma.user.update).not.toHaveBeenCalled();
      },
    );

    it.each(['verifyUser', 'toggleBlockUser'] as const)(
      '%s: allowed for an affiliated médecin',
      async (method) => {
        prisma.user.findUnique.mockResolvedValue(medecin);
        prisma.medecinHopital.findUnique.mockResolvedValue({ medecinId: 3, hopitalId: 7 });
        prisma.user.update.mockResolvedValue({ ...medecin, isBlock: true });
        await expect(service[method](3, hopital)).resolves.toBeDefined();
        expect(prisma.user.update).toHaveBeenCalled();
      },
    );

    it.each(['verifyUser', 'toggleBlockUser'] as const)(
      '%s: an admin manages anyone without affiliation lookup',
      async (method) => {
        prisma.user.findUnique.mockResolvedValue({ userId: 4, userType: UserType.PATIENT });
        prisma.user.update.mockResolvedValue({ userId: 4 });
        await service[method](4, { sub: 1, userType: UserType.ADMIN });
        expect(prisma.medecinHopital.findUnique).not.toHaveBeenCalled();
        expect(prisma.user.update).toHaveBeenCalled();
      },
    );
  });

  describe('listTransactions', () => {
    it('should return transactions', async () => {
      prisma.transaction.findMany.mockResolvedValue([]);
      prisma.transaction.count.mockResolvedValue(0);
      const result = await service.listTransactions({});
      expect(result).toBeDefined();
    });
  });
});
