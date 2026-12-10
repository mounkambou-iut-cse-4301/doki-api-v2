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
import { EmailService } from './../src/utils/email.service';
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

// Aucun email réel : le code envoyé est capturé ici
const emailMock = { sendEmail: jest.fn() };
const lastEmailedCode = (): string => {
  const calls = emailMock.sendEmail.mock.calls;
  const body = String(calls[calls.length - 1][1]);
  return /\b(\d{6})\b/.exec(body)![1];
};

// Table LoginOtp simulée en mémoire
let loginOtps: any[] = [];
const loginOtpMock = {
  create: jest.fn(),
  updateMany: jest.fn(),
  update: jest.fn(),
  findUnique: jest.fn(),
};
const installLoginOtpStore = () => {
  loginOtps = [];
  const matches = (row: any, where: any) =>
    Object.entries(where).every(([k, v]) => row[k] === v);
  loginOtpMock.create.mockImplementation(({ data }: any) => {
    const row = {
      id: loginOtps.length + 1,
      attempts: 0,
      resendCount: 0,
      usedAt: null,
      ...data,
    };
    loginOtps.push(row);
    return Promise.resolve(row);
  });
  loginOtpMock.updateMany.mockImplementation(({ where, data }: any) => {
    const rows = loginOtps.filter((r) => matches(r, where));
    rows.forEach((r) => Object.assign(r, data));
    return Promise.resolve({ count: rows.length });
  });
  loginOtpMock.update.mockImplementation(({ where, data }: any) => {
    const row = loginOtps.find((r) => r.id === where.id);
    Object.assign(row, data);
    return Promise.resolve(row);
  });
  loginOtpMock.findUnique.mockImplementation(({ where }: any) =>
    Promise.resolve(
      loginOtps.find((r) => r.challengeId === where.challengeId) ?? null,
    ),
  );
};

const prismaMock = {
  loginOtp: loginOtpMock,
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
    findMany: jest.fn(),
    update: jest.fn(),
  },
  role: { findMany: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn() },
  permission: { findMany: jest.fn() },
  candidature: { findUnique: jest.fn(), delete: jest.fn() },
  medecinHopital: { findUnique: jest.fn() },
  groupePackage: {
    findUnique: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
  },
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
      .overrideProvider(EmailService)
      .useValue(emailMock)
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
    emailMock.sendEmail.mockResolvedValue(true);
    installLoginOtpStore();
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

    it.each([
      '/ordonances',
      '/suivis',
      '/messageries/conversations',
      '/protocoles-ordonance',
      '/videos',
      '/cas-difficiles',
      '/stats/medecin/{id}',
    ])('documents 401 and the blocked-account 403 on %s', async (path) => {
      const res = await request(app.getHttpServer())
        .get('/api-docs-json')
        .auth(user, pass)
        .expect(200);
      const responses = res.body.paths[path].get.responses;
      expect(responses['401']).toBeDefined();
      expect(
        responses['403'].content['application/json'].schema.example,
      ).toEqual({
        message: 'Votre compte est bloqué.',
        messageE: 'Your account is blocked.',
      });
    });

    it('documents the "not your hospital" 403 on hospital routes', async () => {
      const res = await request(app.getHttpServer())
        .get('/api-docs-json')
        .auth(user, pass)
        .expect(200);
      const forbidden =
        res.body.paths['/api/v1/hopital/{id}/stats'].get.responses['403'];
      expect(
        forbidden.content['application/json'].examples.autreHopital.value,
      ).toEqual({
        message: "Vous n'avez pas accès à cet hôpital.",
        messageE: 'You do not have access to this hospital.',
      });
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

  describe('admin / hôpital login with OTP (phase 3)', () => {
    const staffPassword = 'MotDePasse123';
    let staffHash = '';
    const staff = (over: Record<string, unknown> = {}) => ({
      userId: 7,
      firstName: 'Awa',
      lastName: 'Admin',
      phone: '+237690000007',
      email: 'awa@dokita.com',
      password: staffHash,
      userType: UserType.ADMIN,
      isBlock: false,
      isVerified: true,
      roles: [],
      ...over,
    });

    beforeAll(async () => {
      staffHash = await bcrypt.hash(staffPassword, 4);
    });

    afterEach(() => {
      delete process.env.STAFF_OTP_REQUIRED;
    });

    it('admin: password -> emailed code -> token usable on admin routes', async () => {
      prismaMock.user.findMany.mockResolvedValue([staff()]);

      const step1 = await request(app.getHttpServer())
        .post('/auth/admin/login')
        .send({ phone: '+237690000007', password: staffPassword })
        .expect(201);
      expect(step1.body).toEqual({
        message: 'Code envoyé par email.',
        messageE: 'Code sent by email.',
        challengeId: expect.any(String),
        email: 'a***@dokita.com',
        expiresInSeconds: 300,
      });
      expect(step1.body).not.toHaveProperty('token');
      expect(prismaMock.user.findMany).toHaveBeenCalledWith({
        where: {
          phone: '+237690000007',
          userType: { in: [UserType.ADMIN, UserType.SUPERADMIN] },
        },
      });

      prismaMock.user.findUnique.mockResolvedValue(staff());
      const step2 = await request(app.getHttpServer())
        .post('/auth/admin/verify-otp')
        .send({ challengeId: step1.body.challengeId, otp: lastEmailedCode() })
        .expect(201);
      expect(step2.body).toMatchObject({
        message: 'Connexion réussie.',
        messageE: 'Login successful.',
        token: expect.any(String),
        user: { userId: 7, userType: 'ADMIN' },
      });
      expect(step2.body.user).not.toHaveProperty('password');
      const claims = new JwtService().decode(step2.body.token);
      expect(claims).toMatchObject({ sub: 7, userType: 'ADMIN', otp: true });
      expect(claims.exp - claims.iat).toBe(8 * 3600);

      // le code ne sert qu'une fois
      await request(app.getHttpServer())
        .post('/auth/admin/verify-otp')
        .send({ challengeId: step1.body.challengeId, otp: lastEmailedCode() })
        .expect(400);

      // même avec la bascule active, ce token passe sur une route admin
      process.env.STAFF_OTP_REQUIRED = 'true';
      prismaMock.user.findUnique.mockResolvedValue(activeUser);
      prismaMock.role.findMany.mockResolvedValue([]);
      await request(app.getHttpServer())
        .get('/roles')
        .set('Authorization', `Bearer ${step2.body.token}`)
        .expect(200);
    });

    it('hôpital: only HOPITAL accounts are looked up', async () => {
      prismaMock.user.findMany.mockResolvedValue([]);
      const res = await request(app.getHttpServer())
        .post('/auth/hopital/login')
        .send({ phone: '+237690000008', password: staffPassword })
        .expect(401);
      expect(res.body).toEqual({
        message: 'Identifiants invalides.',
        messageE: 'Invalid credentials.',
      });
      expect(prismaMock.user.findMany).toHaveBeenCalledWith({
        where: {
          phone: '+237690000008',
          userType: { in: [UserType.HOPITAL] },
        },
      });
    });

    it('a code issued for the hôpital space is refused on the admin space (400)', async () => {
      prismaMock.user.findMany.mockResolvedValue([
        staff({ userType: UserType.HOPITAL, phone: '+237690000009' }),
      ]);
      const step1 = await request(app.getHttpServer())
        .post('/auth/hopital/login')
        .send({ phone: '+237690000009', password: staffPassword })
        .expect(201);

      const res = await request(app.getHttpServer())
        .post('/auth/admin/verify-otp')
        .send({ challengeId: step1.body.challengeId, otp: lastEmailedCode() })
        .expect(400);
      expect(res.body).toEqual({
        message: 'Code invalide ou expiré. Reconnectez-vous.',
        messageE: 'Invalid or expired code. Please sign in again.',
      });
    });

    it('wrong code returns 401', async () => {
      prismaMock.user.findMany.mockResolvedValue([
        staff({ phone: '+237690000010' }),
      ]);
      const step1 = await request(app.getHttpServer())
        .post('/auth/admin/login')
        .send({ phone: '+237690000010', password: staffPassword })
        .expect(201);
      const wrong = lastEmailedCode() === '000000' ? '111111' : '000000';

      const res = await request(app.getHttpServer())
        .post('/auth/admin/verify-otp')
        .send({ challengeId: step1.body.challengeId, otp: wrong })
        .expect(401);
      expect(res.body).toEqual({
        message: 'Code incorrect.',
        messageE: 'Incorrect code.',
      });
    });

    it('returns 503 when the email cannot be sent', async () => {
      prismaMock.user.findMany.mockResolvedValue([
        staff({ phone: '+237690000011' }),
      ]);
      emailMock.sendEmail.mockResolvedValue(false);
      const res = await request(app.getHttpServer())
        .post('/auth/admin/login')
        .send({ phone: '+237690000011', password: staffPassword })
        .expect(503);
      expect(res.body).toEqual({
        message: "Impossible d'envoyer le code par email. Réessayez.",
        messageE: 'Could not send the code by email. Please try again.',
      });
    });

    it('returns 400 for an invalid body', async () => {
      await request(app.getHttpServer())
        .post('/auth/admin/verify-otp')
        .send({ challengeId: 'pas-un-uuid', otp: '12' })
        .expect(400);
    });

    describe('cutover STAFF_OTP_REQUIRED=true (phase 3c)', () => {
      beforeEach(() => {
        process.env.STAFF_OTP_REQUIRED = 'true';
      });

      it.each([UserType.ADMIN, UserType.SUPERADMIN, UserType.HOPITAL])(
        '/auth/login refuses %s accounts (403)',
        async (userType) => {
          const res = await request(app.getHttpServer())
            .post('/auth/login')
            .send({ phone: '+237690000012', password: 'x', userType })
            .expect(403);
          expect(res.body).toEqual({
            message:
              "Connectez-vous depuis l'espace administrateur ou hôpital (code envoyé par email).",
            messageE:
              'Please sign in from the admin or hospital portal (code sent by email).',
          });
        },
      );

      it('/auth/login still works the same for PATIENT (mobile)', async () => {
        prismaMock.user.findFirst.mockResolvedValue(null);
        await request(app.getHttpServer())
          .post('/auth/login')
          .send({
            phone: '+237690000013',
            password: 'x',
            userType: UserType.PATIENT,
          })
          .expect(401);
      });

      it('refuses an old admin token without the otp claim (401)', async () => {
        const res = await request(app.getHttpServer())
          .get('/roles')
          .set('Authorization', bearer(UserType.ADMIN))
          .expect(401);
        expect(res.body).toEqual({
          message: 'Session expirée. Reconnectez-vous.',
          messageE: 'Session expired. Please sign in again.',
        });
      });

      it('keeps accepting PATIENT and MEDECIN tokens (mobile apps)', async () => {
        for (const userType of [UserType.PATIENT, UserType.MEDECIN]) {
          const res = await request(app.getHttpServer())
            .get('/roles')
            .set('Authorization', bearer(userType));
          expect(res.status).toBe(403); // passe le JWT, refusé seulement par le rôle
        }
      });
    });
  });

  describe('compatibilité applis mobiles (patient / médecin)', () => {
    afterEach(() => {
      delete process.env.THROTTLE_GLOBAL_LIMIT;
    });

    // Routes appelées sans preuve qu'un token est envoyé : elles restent ouvertes
    // tant que logs/route-audit ne montre pas le contraire (voir AGENTS.md).
    it.each([
      ['get', '/specialities'],
      ['get', '/categories'],
    ] as const)(
      '%s %s is not blocked by auth (no token)',
      async (method, path) => {
        const res = await request(app.getHttpServer())[method](path);
        expect([401, 403, 429]).not.toContain(res.status);
      },
    );

    it('no global rate limit while THROTTLE_GLOBAL_LIMIT is not set (shared mobile IP)', async () => {
      prismaMock.speciality.findMany.mockResolvedValue([]);
      prismaMock.speciality.count.mockResolvedValue(0);
      for (let i = 0; i < 60; i++) {
        await request(app.getHttpServer())
          .get('/specialities')
          .set('X-Forwarded-For', '10.9.9.1')
          .expect(200);
      }
    });

    it('global rate limit only applies once THROTTLE_GLOBAL_LIMIT is set', async () => {
      process.env.THROTTLE_GLOBAL_LIMIT = '3';
      prismaMock.speciality.findMany.mockResolvedValue([]);
      prismaMock.speciality.count.mockResolvedValue(0);
      const get = () =>
        request(app.getHttpServer())
          .get('/specialities')
          .set('X-Forwarded-For', '10.9.9.2');
      for (let i = 0; i < 3; i++) await get().expect(200);
      await get().expect(429);
    });

    it('PATIENT and MEDECIN tokens still pass the JWT guard', async () => {
      for (const userType of [UserType.PATIENT, UserType.MEDECIN]) {
        const res = await request(app.getHttpServer())
          .patch('/auth/change-password')
          .set('Authorization', bearer(userType))
          .send({ oldPassword: 'secret123', newPassword: 'newsecret123' });
        expect(res.status).not.toBe(401);
      }
    });
  });

  describe('internal errors are not leaked (phase 5)', () => {
    it('hides a Prisma error behind a generic message, same status and keys', async () => {
      prismaMock.speciality.findUnique.mockRejectedValue(
        new Error(
          'Invalid `prisma.speciality.findUnique()` invocation: host db.interne:3306',
        ),
      );

      const res = await request(app.getHttpServer())
        .get('/specialities/5')
        .expect(400);

      expect(res.body).toEqual({
        message: 'Erreur lors de la récupération : erreur interne',
        messageE: 'Error while fetching: internal error',
      });
      expect(JSON.stringify(res.body)).not.toContain('prisma');
    });

    it('keeps intentional messages exactly as before (404)', async () => {
      prismaMock.speciality.findUnique.mockResolvedValue(null);
      const res = await request(app.getHttpServer())
        .get('/specialities/5')
        .expect(404);
      expect(res.body).toEqual({
        message: "Spécialité d'ID 5 introuvable.",
        messageE: 'Speciality with ID 5 not found.',
      });
    });
  });

  describe("routes d'administration sans contrôle de rôle (phase 4a)", () => {
    // Données globales de la plateforme : admins uniquement
    const adminRoutes = [
      ['get', '/admins/transactions'],
      ['get', '/admins/transactions/1'],
      ['get', '/admins/stats/overview'],
      ['get', '/admins/stats/revenues-last5'],
      ['get', '/api/v1/retraits/admin/demandes'],
      ['patch', '/api/v1/retraits/admin/demandes/1/completer'],
      ['get', '/api/v1/publicites/admin/toutes'],
      ['post', '/api/v1/publicites/packages'],
      ['patch', '/api/v1/publicites/packages/1'],
      ['post', '/api/v1/settings'],
      ['patch', '/api/v1/settings'],
    ] as const;

    it.each(adminRoutes)(
      '%s %s returns 403 for PATIENT and MEDECIN tokens',
      async (method, path) => {
        for (const userType of [UserType.PATIENT, UserType.MEDECIN]) {
          await request(app.getHttpServer())
            [method](path)
            .set('Authorization', bearer(userType))
            .send({})
            .expect(403);
        }
      },
    );

    it.each(adminRoutes)(
      '%s %s returns 403 for HOPITAL',
      async (method, path) => {
        await request(app.getHttpServer())
          [method](path)
          .set('Authorization', bearer(UserType.HOPITAL))
          .send({})
          .expect(403);
      },
    );

    it.each(adminRoutes)('%s %s lets ADMIN through', async (method, path) => {
      const res = await request(app.getHttpServer())
        [method](path)
        .set('Authorization', bearer(UserType.ADMIN))
        .send({});
      expect([401, 403]).not.toContain(res.status);
    });

    it('GET /admins/stats/top-doctors stays open to any token (the patient app may show it)', async () => {
      const res = await request(app.getHttpServer())
        .get('/admins/stats/top-doctors')
        .set('Authorization', bearer(UserType.PATIENT));
      expect([401, 403]).not.toContain(res.status);
    });
  });

  describe('vérifier / bloquer un utilisateur', () => {
    const routes = [
      ['patch', '/admins/users/3/verify'],
      ['patch', '/admins/users/3/toggle-block'],
    ] as const;
    // userId 3 = utilisateur ciblé ; tout autre id = utilisateur du token (guards)
    const target = (userType: UserType) =>
      prismaMock.user.findUnique.mockImplementation(({ where }: any) =>
        Promise.resolve(
          where.userId === 3
            ? { userId: 3, userType, isBlock: false }
            : activeUser,
        ),
      );

    beforeEach(() => {
      prismaMock.user.update.mockResolvedValue({ userId: 3, isBlock: true });
    });

    it.each(routes)(
      '%s %s returns 403 for PATIENT and MEDECIN tokens',
      async (method, path) => {
        for (const type of [UserType.PATIENT, UserType.MEDECIN]) {
          await request(app.getHttpServer())
            [method](path)
            .set('Authorization', bearer(type))
            .expect(403);
        }
        expect(prismaMock.user.update).not.toHaveBeenCalled();
      },
    );

    it.each(routes)(
      '%s %s: a hospital cannot act on a médecin of another hospital',
      async (method, path) => {
        target(UserType.MEDECIN);
        prismaMock.medecinHopital.findUnique.mockResolvedValue(null);
        const res = await request(app.getHttpServer())
          [method](path)
          .set('Authorization', bearer(UserType.HOPITAL, 10))
          .expect(403);
        expect(res.body).toEqual({
          message: "Ce médecin n'est pas affilié à votre hôpital.",
          messageE: 'This doctor is not affiliated with your hospital.',
        });
        expect(prismaMock.user.update).not.toHaveBeenCalled();
      },
    );

    it.each(routes)(
      '%s %s: a hospital cannot act on a patient (403)',
      async (method, path) => {
        target(UserType.PATIENT);
        await request(app.getHttpServer())
          [method](path)
          .set('Authorization', bearer(UserType.HOPITAL, 10))
          .expect(403);
        expect(prismaMock.user.update).not.toHaveBeenCalled();
      },
    );

    it.each(routes)(
      '%s %s: a hospital acts on its own médecin',
      async (method, path) => {
        target(UserType.MEDECIN);
        prismaMock.medecinHopital.findUnique.mockResolvedValue({
          medecinId: 3,
          hopitalId: 10,
        });
        await request(app.getHttpServer())
          [method](path)
          .set('Authorization', bearer(UserType.HOPITAL, 10))
          .expect(200);
        expect(prismaMock.medecinHopital.findUnique).toHaveBeenCalledWith({
          where: { medecinId_hopitalId: { medecinId: 3, hopitalId: 10 } },
        });
      },
    );

    it.each(routes)('%s %s: an admin acts on anyone', async (method, path) => {
      target(UserType.PATIENT);
      await request(app.getHttpServer())
        [method](path)
        .set('Authorization', bearer(UserType.ADMIN))
        .expect(200);
      expect(prismaMock.medecinHopital.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('compte bloqué : retraits et publicités', () => {
    it.each([
      ['get', '/api/v1/retraits/demandes/utilisateur'],
      ['post', '/api/v1/retraits/demandes'],
      ['get', '/api/v1/publicites'],
    ] as const)(
      '%s %s returns 403 for a blocked médecin',
      async (method, path) => {
        prismaMock.user.findUnique.mockResolvedValue({
          ...activeUser,
          isBlock: true,
        });
        const res = await request(app.getHttpServer())
          [method](path)
          .set('Authorization', bearer(UserType.MEDECIN))
          .send({})
          .expect(403);
        expect(res.body).toEqual({
          message: 'Votre compte est bloqué.',
          messageE: 'Your account is blocked.',
        });
      },
    );

    it('an unverified (but not blocked) médecin keeps access', async () => {
      prismaMock.user.findUnique.mockResolvedValue({
        ...activeUser,
        isVerified: false,
      });
      const res = await request(app.getHttpServer())
        .get('/api/v1/retraits/demandes/utilisateur')
        .set('Authorization', bearer(UserType.MEDECIN));
      expect([401, 403]).not.toContain(res.status);
    });
  });

  describe('candidatures : accepter / refuser', () => {
    const routes = [
      ['patch', '/api/v1/candidature/5/accept'],
      ['delete', '/api/v1/candidature/5/reject'],
    ] as const;
    // Statut déjà traité : la requête passe les contrôles puis s'arrête en 400
    const candidatureOf = (hopitalId: number) => ({
      candidatureId: 5,
      medecinId: 2,
      hopitalId,
      status: 'CONFIRMED',
      medecin: { userId: 2, firstName: 'D', lastName: 'M', expotoken: null },
      hopital: {
        userId: hopitalId,
        firstName: 'H',
        hospitalName: 'H',
        city: 'C',
      },
    });

    it.each(routes)(
      '%s %s is refused to a médecin or a patient (403)',
      async (method, path) => {
        for (const type of [UserType.MEDECIN, UserType.PATIENT]) {
          await request(app.getHttpServer())
            [method](path)
            .set('Authorization', bearer(type))
            .expect(403);
        }
        expect(prismaMock.candidature.findUnique).not.toHaveBeenCalled();
      },
    );

    it.each(routes)(
      '%s %s is refused to another hospital (403)',
      async (method, path) => {
        prismaMock.candidature.findUnique.mockResolvedValue(candidatureOf(10));
        const res = await request(app.getHttpServer())
          [method](path)
          .set('Authorization', bearer(UserType.HOPITAL, 99))
          .expect(403);
        expect(res.body.messageE).toBe(
          'This application is not addressed to your hospital.',
        );
        expect(prismaMock.candidature.delete).not.toHaveBeenCalled();
      },
    );

    it.each(routes)(
      '%s %s lets the recipient hospital and an admin through',
      async (method, path) => {
        prismaMock.candidature.findUnique.mockResolvedValue(candidatureOf(10));
        for (const [type, sub] of [
          [UserType.HOPITAL, 10],
          [UserType.ADMIN, 1],
          [UserType.SUPERADMIN, 1],
        ] as const) {
          await request(app.getHttpServer())
            [method](path)
            .set('Authorization', bearer(type, sub))
            .expect(400);
        }
      },
    );
  });

  describe('packages (catalogue global)', () => {
    const writeRoutes = [
      ['post', '/api/v1/packages'],
      ['patch', '/api/v1/packages/4'],
      ['delete', '/api/v1/packages/4'],
      ['post', '/api/v1/packages/4/activate'],
      ['post', '/api/v1/packages/4/deactivate'],
    ] as const;

    it.each(writeRoutes)(
      '%s %s is refused to a hospital, a médecin or a patient (403)',
      async (method, path) => {
        for (const type of [
          UserType.HOPITAL,
          UserType.MEDECIN,
          UserType.PATIENT,
        ]) {
          await request(app.getHttpServer())
            [method](path)
            .set('Authorization', bearer(type))
            .send({})
            .expect(403);
        }
        expect(prismaMock.groupePackage.findUnique).not.toHaveBeenCalled();
      },
    );

    it.each(writeRoutes)(
      '%s %s lets an admin through',
      async (method, path) => {
        prismaMock.groupePackage.findUnique.mockResolvedValue(null);
        for (const type of [UserType.ADMIN, UserType.SUPERADMIN]) {
          const res = await request(app.getHttpServer())
            [method](path)
            .set('Authorization', bearer(type))
            .send({});
          expect([401, 403]).not.toContain(res.status);
        }
      },
    );

    it('GET /api/v1/packages stays open to the patient app', async () => {
      prismaMock.groupePackage.findMany.mockResolvedValue([]);
      prismaMock.groupePackage.count.mockResolvedValue(0);
      const res = await request(app.getHttpServer())
        .get('/api/v1/packages')
        .set('Authorization', bearer(UserType.PATIENT));
      expect([401, 403]).not.toContain(res.status);
    });
  });

  describe('hôpitaux : chacun ne gère que le sien', () => {
    const NOT_YOURS = {
      message: "Vous n'avez pas accès à cet hôpital.",
      messageE: 'You do not have access to this hospital.',
    };
    const managed = [
      ['patch', '/api/v1/hopital/10', {}],
      ['post', '/api/v1/hopital/10/medecins', { medecinIds: [5] }],
      ['get', '/api/v1/hopital/10/reservations', undefined],
      ['get', '/api/v1/hopital/10/stats', undefined],
    ] as const;
    const call = (
      method: string,
      path: string,
      body: unknown,
      auth: string,
    ) => {
      const r = (request(app.getHttpServer()) as any)
        [method](path)
        .set('Authorization', auth);
      return body === undefined ? r : r.send(body);
    };
    // hôpital ciblé : introuvable (404) une fois les contrôles d'accès passés
    const targetMissing = () =>
      prismaMock.user.findUnique.mockImplementation(({ where }: any) =>
        Promise.resolve(where.userType ? null : activeUser),
      );

    it.each(managed)(
      '%s %s: 403 for a patient or a médecin',
      async (method, path, body) => {
        for (const type of [UserType.PATIENT, UserType.MEDECIN]) {
          await call(method, path, body, bearer(type)).expect(403);
        }
      },
    );

    it.each(managed)(
      '%s %s: 403 for another hospital',
      async (method, path, body) => {
        targetMissing();
        const res = await call(
          method,
          path,
          body,
          bearer(UserType.HOPITAL, 99),
        ).expect(403);
        expect(res.body).toEqual(NOT_YOURS);
      },
    );

    it.each(managed)(
      '%s %s: the hospital itself and an admin get through',
      async (method, path, body) => {
        targetMissing();
        for (const auth of [
          bearer(UserType.HOPITAL, 10),
          bearer(UserType.ADMIN),
        ]) {
          await call(method, path, body, auth).expect(404);
        }
      },
    );

    describe('DELETE /api/v1/hopital/:id/medecins', () => {
      const path = '/api/v1/hopital/10/medecins';

      it('403 for another hospital, a patient, or a médecin removing someone else', async () => {
        targetMissing();
        for (const [auth, ids] of [
          [bearer(UserType.HOPITAL, 99), [5]],
          [bearer(UserType.PATIENT, 5), [5]],
          [bearer(UserType.MEDECIN, 5), [6]],
          [bearer(UserType.MEDECIN, 5), [5, 6]],
        ] as const) {
          const res = await call(
            'delete',
            path,
            { medecinIds: ids },
            auth,
          ).expect(403);
          expect(res.body).toEqual(NOT_YOURS);
        }
      });

      it('a médecin can remove himself (médecin app); the hospital and an admin get through', async () => {
        targetMissing();
        for (const auth of [
          bearer(UserType.MEDECIN, 5),
          bearer(UserType.HOPITAL, 10),
          bearer(UserType.ADMIN),
        ]) {
          await call('delete', path, { medecinIds: [5] }, auth).expect(404);
        }
      });
    });

    it('listing hospitals and their médecins stays open to the mobile apps', async () => {
      targetMissing();
      for (const path of [
        '/api/v1/hopital/10',
        '/api/v1/hopital/10/medecins',
      ]) {
        const res = await call(
          'get',
          path,
          undefined,
          bearer(UserType.PATIENT),
        );
        expect([401, 403]).not.toContain(res.status);
      }
    });
  });

  describe('données médicales : JWT obligatoire', () => {
    const protectedRoutes = [
      ['post', '/ordonances'],
      ['get', '/ordonances'],
      ['get', '/ordonances/1'],
      ['patch', '/ordonances/1'],
      ['delete', '/ordonances/1'],
      ['get', '/suivis'],
      ['get', '/suivis/1'],
      ['post', '/suivis'],
      ['patch', '/suivis/1'],
      ['delete', '/suivis/1'],
      ['post', '/messageries/messages'],
      ['get', '/messageries/conversations'],
      ['get', '/messageries/conversations/1'],
      ['get', '/messageries/conversations/1/messages'],
      ['patch', '/messageries/conversations/1/read'],
      ['get', '/messageries/unread-overview'],
      ['post', '/messageries/fiches/requests'],
      ['post', '/messageries/fiches/responses'],
      ['get', '/messageries/fiches/responses/by-conversation/1'],
      ['get', '/messageries/fiches/responses/by-conversation/1/fiches/1'],
      ['get', '/messageries/fiches/summary-mistidracs/by-conversation/1'],
      ['post', '/messageries/explain-question'],
      ['post', '/protocoles-ordonance/medicaments'],
      ['get', '/protocoles-ordonance/medicaments'],
      ['get', '/protocoles-ordonance/medicaments/1'],
      ['patch', '/protocoles-ordonance/medicaments/1'],
      ['delete', '/protocoles-ordonance/medicaments/1'],
      ['post', '/protocoles-ordonance'],
      ['get', '/protocoles-ordonance'],
      ['get', '/protocoles-ordonance/1'],
      ['patch', '/protocoles-ordonance/1'],
      ['post', '/videos'],
      ['get', '/videos'],
      ['get', '/videos/1'],
      ['patch', '/videos/1'],
      ['post', '/cas-difficiles'],
      ['get', '/cas-difficiles'],
      ['post', '/cas-difficiles/1/messages'],
      ['get', '/cas-difficiles/1/messages'],
      ['patch', '/cas-difficiles/1/read'],
      ['get', '/cas-difficiles/1/unread-count'],
      ['get', '/stats/medecin/1'],
    ] as const;

    it.each(protectedRoutes)(
      '%s %s: 401 without a token',
      async (method, path) => {
        await request(app.getHttpServer())[method](path).send({}).expect(401);
      },
    );

    it.each(protectedRoutes)(
      '%s %s: 403 for a blocked account',
      async (method, path) => {
        prismaMock.user.findUnique.mockResolvedValue({
          ...activeUser,
          isBlock: true,
        });
        const res = await request(app.getHttpServer())
          [method](path)
          .set('Authorization', bearer(UserType.MEDECIN))
          .send({})
          .expect(403);
        expect(res.body).toEqual({
          message: 'Votre compte est bloqué.',
          messageE: 'Your account is blocked.',
        });
      },
    );

    it.each(protectedRoutes)(
      '%s %s: a patient or a médecin with a valid token gets through, even unverified',
      async (method, path) => {
        prismaMock.user.findUnique.mockResolvedValue({
          ...activeUser,
          isVerified: false,
        });
        for (const type of [UserType.PATIENT, UserType.MEDECIN]) {
          const res = await request(app.getHttpServer())
            [method](path)
            .set('Authorization', bearer(type))
            .send({});
          // ni 401 ni « compte bloqué » ; un 403 métier éventuel reste possible
          expect(res.status).not.toBe(401);
          expect(res.body).not.toEqual({
            message: 'Votre compte est bloqué.',
            messageE: 'Your account is blocked.',
          });
        }
      },
    );
  });

  describe('guarded routes', () => {
    it.each([
      ['get', '/fiches'],
      ['get', '/fiches/1'],
      ['patch', '/fiches/1'],
      ['delete', '/fiches/1'],
      ['post', '/fiches/1/responses'],
      ['get', '/fiches/1/responses'],
      ['get', '/fiches/1/responses/1'],
      ['get', '/formations-continues'],
      ['get', '/formations-continues/1'],
      ['post', '/formations-continues'],
      ['patch', '/formations-continues/1'],
    ] as const)(
      '%s %s rejects a request without a JWT (401)',
      async (method, path) => {
        await request(app.getHttpServer())[method](path).send({}).expect(401);
      },
    );

    it('rejects PATCH /auth/change-password without a JWT (401)', async () => {
      await request(app.getHttpServer())
        .patch('/auth/change-password')
        .send({ oldPassword: rawPassword, newPassword: 'newsecret123' })
        .expect(401);
    });
  });
});
