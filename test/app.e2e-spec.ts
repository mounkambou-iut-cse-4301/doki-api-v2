import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { App } from 'supertest/types';
import * as bcrypt from 'bcryptjs';
import { AppModule } from './../src/app.module';
import { setupApp } from './../src/app.setup';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { PrismaService } from './../src/prisma/prisma.service';
import { UserType } from 'generated/prisma';
import { JwtService } from '@nestjs/jwt';

// Valeur factice : les tests ne dépendent pas de .env (ConfigModule ne l'écrase pas)
process.env.JWT_SECRET = 'e2e-jwt-secret-factice';

const tokenFor = (userType: UserType, sub = 1) =>
  new JwtService().sign(
    { sub, phone: '+237600000000', userType },
    { secret: process.env.JWT_SECRET },
  );
const bearer = (userType: UserType, sub = 1) =>
  `Bearer ${tokenFor(userType, sub)}`;
const activeUser = { userId: 1, isBlock: false, isVerified: true };

const prismaMock = {
  speciality: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  user: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
  },
  role: { findMany: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn() },
  permission: { findMany: jest.fn() },
  $transaction: jest.fn((arg: any) => {
    if (typeof arg === 'function') return arg(prismaMock);
    return Promise.all(arg);
  }),
  $connect: jest.fn(),
  $disconnect: jest.fn(),
};

describe('Doki API (integration)', () => {
  let app: INestApplication<App>;
  const rawPassword = 'secret123';
  let passwordHash = '';

  beforeAll(async () => {
    passwordHash = await bcrypt.hash(rawPassword, 10);

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleFixture.createNestApplication();
    setupApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.resetAllMocks();
    prismaMock.$transaction.mockImplementation((arg: any) => {
      if (typeof arg === 'function') return arg(prismaMock);
      return Promise.all(arg);
    });
    // ActiveAndVerifiedGuard : utilisateur actif et vérifié par défaut
    prismaMock.user.findUnique.mockResolvedValue(activeUser);
  });

  describe('base module wiring', () => {
    it('boots the whole application graph', () => {
      expect(app).toBeDefined();
    });
  });

  describe('GET /specialities', () => {
    it('returns a paginated list (200)', async () => {
      prismaMock.speciality.findMany.mockResolvedValue([]);
      prismaMock.speciality.count.mockResolvedValue(0);

      const res = await request(app.getHttpServer())
        .get('/specialities')
        .expect(200);

      expect(res.body).toHaveProperty('items');
      expect(res.body).toHaveProperty('meta');
      expect(res.body.meta).toMatchObject({
        total: 0,
        page: 1,
        limit: 10,
        lastPage: 0,
      });
    });

    it('rejects an invalid page with 400 (validation pipe)', async () => {
      await request(app.getHttpServer())
        .get('/specialities?page=0')
        .expect(400);
    });
  });

  describe('GET /specialities/:id', () => {
    it('returns 404 when the speciality does not exist', async () => {
      prismaMock.speciality.findUnique.mockResolvedValue(null);

      await request(app.getHttpServer()).get('/specialities/999').expect(404);
    });

    it('rejects a non-numeric id with 400 (ParseIntPipe)', async () => {
      await request(app.getHttpServer()).get('/specialities/abc').expect(400);
    });
  });

  describe('POST /specialities', () => {
    const validBody = {
      name: 'Cardiologie',
      consultationPrice: 5000,
      consultationDuration: 30,
      planMonthAmount: 10000,
      numberOfTimePlanReservation: 4,
    };

    it('creates a speciality (201)', async () => {
      prismaMock.speciality.findFirst.mockResolvedValue(null);
      prismaMock.speciality.create.mockImplementation(({ data }: any) => ({
        specialityId: 1,
        ...data,
      }));

      const res = await request(app.getHttpServer())
        .post('/specialities')
        .set('Authorization', bearer(UserType.ADMIN))
        .send(validBody)
        .expect(201);

      expect(res.body).toMatchObject({ specialityId: 1, name: 'Cardiologie' });
      expect(prismaMock.speciality.create).toHaveBeenCalledTimes(1);
    });

    it('returns 409 when the name already exists', async () => {
      prismaMock.speciality.findFirst.mockResolvedValue({
        specialityId: 1,
        name: 'Cardiologie',
      });

      await request(app.getHttpServer())
        .post('/specialities')
        .set('Authorization', bearer(UserType.ADMIN))
        .send(validBody)
        .expect(409);
    });

    it('returns 400 for an invalid payload (validation pipe)', async () => {
      await request(app.getHttpServer())
        .post('/specialities')
        .set('Authorization', bearer(UserType.ADMIN))
        .send({ name: '' })
        .expect(400);
    });

    it('returns 401 without a token', async () => {
      await request(app.getHttpServer())
        .post('/specialities')
        .send(validBody)
        .expect(401);
      expect(prismaMock.speciality.create).not.toHaveBeenCalled();
    });

    it.each([UserType.PATIENT, UserType.MEDECIN, UserType.HOPITAL])(
      'returns 403 for a %s token',
      async (userType) => {
        const res = await request(app.getHttpServer())
          .post('/specialities')
          .set('Authorization', bearer(userType))
          .send(validBody)
          .expect(403);
        expect(res.body).toMatchObject({
          message: "Vous n'avez pas les droits pour cette action.",
          messageE: 'You do not have permission for this action.',
        });
        expect(prismaMock.speciality.create).not.toHaveBeenCalled();
      },
    );
  });

  describe('admin-only routes (phase 1)', () => {
    it.each([
      ['post', '/roles'],
      ['get', '/roles'],
      ['post', '/role-permissions/assign'],
      ['get', '/permissions'],
      ['post', '/users/signup/admin'],
      ['post', '/users/3/roles'],
      ['post', '/categories'],
      ['post', '/videos'],
    ] as const)('%s %s returns 401 without a token', async (method, path) => {
      await request(app.getHttpServer())[method](path).send({}).expect(401);
    });

    it.each([
      ['post', '/roles'],
      ['post', '/role-permissions/assign'],
      ['post', '/users/signup/admin'],
      ['post', '/users/3/roles'],
    ] as const)(
      '%s %s returns 403 for a PATIENT token',
      async (method, path) => {
        await request(app.getHttpServer())
          [method](path)
          .set('Authorization', bearer(UserType.PATIENT))
          .send({ roleId: 1 })
          .expect(403);
      },
    );

    it('lets an ADMIN through the guards (GET /roles reaches the service)', async () => {
      prismaMock.role.findMany.mockResolvedValue([]);
      await request(app.getHttpServer())
        .get('/roles')
        .set('Authorization', bearer(UserType.ADMIN))
        .expect(200);
      expect(prismaMock.role.findMany).toHaveBeenCalled();
    });

    it('refuses isSuperAdmin from a simple admin (403)', async () => {
      prismaMock.user.findUnique
        .mockResolvedValueOnce(activeUser) // ActiveAndVerifiedGuard
        .mockResolvedValueOnce({ userType: UserType.ADMIN, roles: [] }); // demandeur
      const res = await request(app.getHttpServer())
        .post('/users/signup/admin')
        .set('Authorization', bearer(UserType.ADMIN, 2))
        .send({
          firstName: 'Eve',
          lastName: 'Test',
          sex: 'FEMALE',
          email: 'eve@test.com',
          phone: '+237611111111',
          password: 'secret123',
          isSuperAdmin: true,
        })
        .expect(403);
      expect(res.body).toEqual({
        message:
          'Seul un super administrateur peut créer un super administrateur ou attribuer ce rôle.',
        messageE:
          'Only a super admin can create a super admin or grant this role.',
      });
    });
  });

  describe('POST /auth/login', () => {
    it('rejects an invalid payload with 400', async () => {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ phone: '' })
        .expect(400);
    });

    it('returns 401 for unknown credentials', async () => {
      prismaMock.user.findFirst.mockResolvedValue(null);

      await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          phone: '+237600000000',
          password: rawPassword,
          userType: UserType.PATIENT,
        })
        .expect(401);
    });

    it('returns a JWT and a sanitized user on success (201)', async () => {
      prismaMock.user.findFirst.mockResolvedValue({
        userId: 1,
        firstName: 'John',
        lastName: 'Doe',
        phone: '+237600000000',
        email: 'john@test.com',
        password: passwordHash,
        userType: UserType.PATIENT,
        isBlock: false,
        isVerified: true,
        roles: [],
      });

      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          phone: '+237600000000',
          password: rawPassword,
          userType: UserType.PATIENT,
        })
        .expect(201);

      expect(res.body).toHaveProperty('token');
      expect(res.body).toHaveProperty('user');
      expect(res.body.user).not.toHaveProperty('password');
      expect(res.body.roles).toEqual([]);
    });
  });

  describe('Swagger /api-docs (HTTP Basic)', () => {
    const user = 'doc-user-test';
    const pass = 'doc-pass-test';
    const saved = {
      user: process.env.SWAGGER_USERNAME,
      pass: process.env.SWAGGER_PASSWORD,
    };

    const restore = (key: string, value: string | undefined) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    };

    beforeEach(() => {
      process.env.SWAGGER_USERNAME = user;
      process.env.SWAGGER_PASSWORD = pass;
    });

    afterAll(() => {
      restore('SWAGGER_USERNAME', saved.user);
      restore('SWAGGER_PASSWORD', saved.pass);
    });

    it.each(['/api-docs', '/api-docs-json'])(
      'returns 401 on %s without credentials',
      async (path) => {
        const res = await request(app.getHttpServer()).get(path).expect(401);
        expect(res.headers['www-authenticate']).toContain('Basic');
        expect(res.body).toEqual({
          message: 'Identifiants requis pour la documentation.',
          messageE: 'Credentials required for the documentation.',
        });
      },
    );

    it('returns 401 with wrong credentials', async () => {
      await request(app.getHttpServer())
        .get('/api-docs-json')
        .auth(user, 'wrong-password')
        .expect(401);
    });

    it('returns 200 with the right credentials', async () => {
      const res = await request(app.getHttpServer())
        .get('/api-docs-json')
        .auth(user, pass)
        .expect(200);
      expect(res.body).toHaveProperty('openapi');
    });

    it.each(['SWAGGER_USERNAME', 'SWAGGER_PASSWORD'])(
      'returns 503 when %s is missing, even with credentials',
      async (key) => {
        delete process.env[key];
        const res = await request(app.getHttpServer())
          .get('/api-docs')
          .auth(user, pass)
          .expect(503);
        expect(res.body).toEqual({
          message: 'Documentation indisponible.',
          messageE: 'Documentation unavailable.',
        });
      },
    );
  });

  describe('route audit (observation, ROUTE_AUDIT_ENABLED)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'route-audit-'));

    afterAll(() => {
      delete process.env.ROUTE_AUDIT_ENABLED;
      delete process.env.ROUTE_AUDIT_DIR;
      rmSync(dir, { recursive: true, force: true });
    });

    it('logs the route pattern without changing the response', async () => {
      process.env.ROUTE_AUDIT_ENABLED = 'true';
      process.env.ROUTE_AUDIT_DIR = dir;
      prismaMock.speciality.findUnique.mockResolvedValue(null);

      await request(app.getHttpServer())
        .get('/specialities/999')
        .set('User-Agent', 'okhttp/4.9.2')
        .expect(404);

      let lines: string[] = [];
      for (let i = 0; i < 20 && lines.length === 0; i++) {
        await new Promise((r) => setTimeout(r, 25));
        const files = readdirSync(dir);
        if (files.length) {
          lines = readFileSync(join(dir, files[0]), 'utf8').trim().split('\n');
        }
      }
      const entry = JSON.parse(lines[lines.length - 1]);
      expect(entry).toMatchObject({
        method: 'GET',
        route: '/specialities/:id',
        status: 404,
        auth: 'none',
        client: 'other',
        idCheck: 'n/a',
      });
    });
  });

  describe('rate limiting (phase 2)', () => {
    const login = (phone: string, ip: string) =>
      request(app.getHttpServer())
        .post('/auth/login')
        .set('X-Forwarded-For', ip)
        .send({ phone, password: 'wrong', userType: UserType.PATIENT });

    it('returns 429 with { message, messageE } after 5 attempts on the same account from the same IP', async () => {
      const phone = '+237699000001';
      for (let i = 0; i < 5; i++) await login(phone, '10.0.0.1').expect(401);

      const res = await login(phone, '10.0.0.1').expect(429);
      expect(res.body).toEqual({
        message: 'Trop de tentatives. Réessayez dans quelques minutes.',
        messageE: 'Too many attempts. Please try again in a few minutes.',
      });
    });

    it('does not block another account behind the same IP (shared mobile IP)', async () => {
      const ip = '10.0.0.2';
      for (let i = 0; i < 5; i++) await login('+237699000002', ip).expect(401);
      await login('+237699000003', ip).expect(401);
    });

    it('uses the client IP forwarded by nginx (X-Forwarded-For from loopback)', async () => {
      const phone = '+237699000004';
      for (let i = 0; i < 5; i++) await login(phone, '10.0.0.3').expect(401);
      await login(phone, '10.0.0.4').expect(401);
    });

    it('does not apply the strict auth limit to ordinary routes', async () => {
      prismaMock.speciality.findMany.mockResolvedValue([]);
      prismaMock.speciality.count.mockResolvedValue(0);
      for (let i = 0; i < 8; i++) {
        await request(app.getHttpServer()).get('/specialities').expect(200);
      }
    });
  });

  describe('security headers and CORS (phase 2)', () => {
    afterEach(() => {
      delete process.env.CORS_ORIGINS;
    });

    it('sets helmet headers', async () => {
      const res = await request(app.getHttpServer()).get('/api-docs-json');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-powered-by']).toBeUndefined();
    });

    it('keeps accepting any origin while CORS_ORIGINS is not set', async () => {
      const res = await request(app.getHttpServer())
        .options('/specialities')
        .set('Origin', 'https://n-importe-quoi.example')
        .set('Access-Control-Request-Method', 'GET')
        .expect(204);
      expect(res.headers['access-control-allow-origin']).toBe(
        'https://n-importe-quoi.example',
      );
    });

    it('only allows listed browser origins when CORS_ORIGINS is set', async () => {
      process.env.CORS_ORIGINS =
        'https://admin.example, https://hopital.example/';
      const allowed = await request(app.getHttpServer())
        .options('/specialities')
        .set('Origin', 'https://hopital.example')
        .set('Access-Control-Request-Method', 'GET');
      expect(allowed.headers['access-control-allow-origin']).toBe(
        'https://hopital.example',
      );

      const refused = await request(app.getHttpServer())
        .options('/specialities')
        .set('Origin', 'https://evil.example')
        .set('Access-Control-Request-Method', 'GET');
      expect(refused.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('always accepts requests without Origin (mobile apps)', async () => {
      process.env.CORS_ORIGINS = 'https://admin.example';
      prismaMock.speciality.findMany.mockResolvedValue([]);
      prismaMock.speciality.count.mockResolvedValue(0);
      await request(app.getHttpServer()).get('/specialities').expect(200);
    });
  });

  describe('guarded routes', () => {
    it('rejects PATCH /auth/change-password without a JWT (401)', async () => {
      await request(app.getHttpServer())
        .patch('/auth/change-password')
        .send({ oldPassword: rawPassword, newPassword: 'newsecret123' })
        .expect(401);
    });
  });
});
