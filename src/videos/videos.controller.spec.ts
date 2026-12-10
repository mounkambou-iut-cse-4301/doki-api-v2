import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { ActiveAndVerifiedGuard } from 'src/auth/guards/active-verified.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { NotBlockedGuard } from 'src/auth/guards/not-blocked.guard';
import { Test, TestingModule } from '@nestjs/testing';
import { VideosController } from './videos.controller';
import { VideosService } from './videos.service';

describe('VideosController', () => {
  let controller: VideosController;
  let svc: Record<string, jest.Mock>;

  beforeEach(async () => {
    svc = {
      create: jest.fn(),
      update: jest.fn(),
      findAll: jest.fn(),
      findOne: jest.fn(),
    };
    const module: TestingModule = await Test.createTestingModule({
      controllers: [VideosController],
      providers: [{ provide: VideosService, useValue: svc }],
    })
      // Guards testés en e2e (test/app.e2e-spec.ts) ; ici on teste la délégation
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(NotBlockedGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(ActiveAndVerifiedGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();
    controller = module.get(VideosController);
  });

  it('should delegate create', async () => {
    svc.create.mockResolvedValue({ video: {} });
    await controller.create({} as any);
    expect(svc.create).toHaveBeenCalled();
  });
  it('should delegate findAll', async () => {
    svc.findAll.mockResolvedValue({ items: [] });
    await controller.findAll({});
    expect(svc.findAll).toHaveBeenCalled();
  });
  it('should delegate findOne', async () => {
    svc.findOne.mockResolvedValue({ video: {} });
    await controller.findOne(1);
    expect(svc.findOne).toHaveBeenCalledWith(1);
  });
  it('should delegate update', async () => {
    svc.update.mockResolvedValue({ video: {} });
    await controller.update(1, {} as any);
    expect(svc.update).toHaveBeenCalledWith(1, {} as any);
  });

  it('keeps POST/PATCH /videos open (the médecin app may create videos)', () => {
    for (const handler of [
      VideosController.prototype.create,
      VideosController.prototype.update,
    ]) {
      expect(Reflect.getMetadata('__guards__', handler)).toBeUndefined();
    }
  });
});
