import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { setupApp } from '../src/setup-app';
import { Role } from '../src/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { UsersService } from '../src/modules/users/users.service';

const PASSWORD = 'PartnerE2E!2026';
const EMAIL = 'partner-me-e2e@taskbox.pk';
const PHONE = '+923009998877';

describe('Partner self routes (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let users: UsersService;
  let token: string;
  let partnerId: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    setupApp(app);
    await app.init();

    prisma = app.get(PrismaService);
    users = app.get(UsersService);

    // Fresh partner identity: clear any prior rows, then create user + partner.
    await prisma.partner.deleteMany({
      where: { OR: [{ phone: PHONE }, { user: { email: EMAIL } }] },
    });
    await prisma.user.deleteMany({ where: { email: EMAIL } });

    const user = await users.create({
      email: EMAIL,
      password: PASSWORD,
      name: 'E2E Partner',
      roles: [Role.PARTNER],
    });
    const partner = await prisma.partner.create({
      data: { userId: user.id, name: 'E2E Partner', phone: PHONE, email: EMAIL },
    });
    partnerId = partner.id;

    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: EMAIL, password: PASSWORD });
    token = login.body.data.accessToken;
    expect(login.body.data.user.roles).toEqual([Role.PARTNER]);
  });

  afterAll(async () => {
    await prisma.partner.deleteMany({ where: { phone: PHONE } });
    await prisma.user.deleteMany({ where: { email: EMAIL } });
    await prisma.$disconnect();
    await app.close();
  });

  it('GET /partners/me returns the caller’s own partner profile', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/partners/me')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(partnerId);
    expect(res.body.data.phone).toBe(PHONE);
  });

  it('PATCH /api/v1/partners/me/availability toggles the caller’s availability', async () => {
    const res = await request(app.getHttpServer())
      .patch('/api/v1/partners/me/availability')
      .set('Authorization', `Bearer ${token}`)
      .send({ availability: false });
    expect(res.status).toBe(200);
    expect(res.body.data.availability).toBe(false);
  });

  it('forbids the admin-only GET /api/v1/partners/:id for a PARTNER token', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/partners/${partnerId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
  });
});
