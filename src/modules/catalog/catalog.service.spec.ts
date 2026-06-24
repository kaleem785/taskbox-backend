import { NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../prisma/prisma.service';
import { CatalogService } from './catalog.service';

/**
 * Covers the mobile aggregators added for the customer app. Prisma is fully
 * mocked — these are composition/shape assertions, no DB.
 */
describe('CatalogService mobile aggregators', () => {
  let service: CatalogService;
  let prisma: {
    category: { findMany: jest.Mock; findUnique: jest.Mock };
    homeSection: { findMany: jest.Mock };
    service: { findMany: jest.Mock; findUnique: jest.Mock };
    serviceVariant: { findMany: jest.Mock };
    tab: { findMany: jest.Mock; findUnique: jest.Mock };
    package: { findMany: jest.Mock };
  };

  beforeEach(() => {
    prisma = {
      category: { findMany: jest.fn(), findUnique: jest.fn() },
      homeSection: { findMany: jest.fn() },
      service: { findMany: jest.fn(), findUnique: jest.fn() },
      serviceVariant: { findMany: jest.fn() },
      tab: { findMany: jest.fn(), findUnique: jest.fn() },
      package: { findMany: jest.fn() },
    };
    service = new CatalogService(prisma as unknown as PrismaService);
  });

  describe('getMobileHome', () => {
    it('composes active categories with the resolved home layout', async () => {
      prisma.category.findMany.mockResolvedValue([{ id: 'cat1' }]);
      prisma.homeSection.findMany.mockResolvedValue([]);

      const result = await service.getMobileHome();

      expect(prisma.category.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { active: true } }),
      );
      expect(result).toEqual({ categories: [{ id: 'cat1' }], sections: [] });
    });
  });

  describe('listTopServices', () => {
    it('filters by active + isPopular, scoped to the category', () => {
      prisma.service.findMany.mockResolvedValue([]);

      void service.listTopServices({ categoryId: 'cat1' });

      const arg = prisma.service.findMany.mock.calls[0][0];
      expect(arg.where).toEqual(
        expect.objectContaining({
          active: true,
          isPopular: true,
          categoryId: 'cat1',
        }),
      );
      expect(arg.take).toBe(10);
    });
  });

  describe('getMobileCategory', () => {
    it('returns category, top services (isPopular) and the full service list', async () => {
      prisma.category.findUnique.mockResolvedValue({ id: 'cat1' });
      prisma.service.findMany
        .mockResolvedValueOnce([{ id: 'top1' }]) // listTopServices
        .mockResolvedValueOnce([{ id: 'svc1' }, { id: 'svc2' }]); // listServices

      const result = await service.getMobileCategory('cat1');

      expect(prisma.service.findMany.mock.calls[0][0].where).toEqual(
        expect.objectContaining({ isPopular: true, categoryId: 'cat1' }),
      );
      expect(result).toEqual({
        category: { id: 'cat1' },
        topServices: [{ id: 'top1' }],
        services: [{ id: 'svc1' }, { id: 'svc2' }],
      });
    });

    it('throws when the category does not exist', async () => {
      prisma.category.findUnique.mockResolvedValue(null);
      await expect(service.getMobileCategory('missing')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('getServiceTabs', () => {
    it('only returns tabs that have an active variant in this service', () => {
      prisma.tab.findMany.mockResolvedValue([]);

      void service.getServiceTabs('svc1');

      const arg = prisma.tab.findMany.mock.calls[0][0];
      expect(arg.where.variants).toEqual({
        some: { variant: { serviceId: 'svc1', active: true } },
      });
      expect(arg.where.active).toBe(true);
    });
  });

  describe('getMobileService', () => {
    it('composes service, tabs, variants and packages', async () => {
      prisma.service.findUnique.mockResolvedValue({ id: 'svc1' });
      prisma.tab.findMany.mockResolvedValue([
        { id: 't1', slug: 'offers', name: 'Offers' },
      ]);
      prisma.serviceVariant.findMany.mockResolvedValue([
        { id: 'v1', name: 'Basic', tabs: [] },
      ]);
      prisma.package.findMany.mockResolvedValue([{ id: 'p1' }]);

      const result = await service.getMobileService('svc1');

      expect(result.service).toEqual({ id: 'svc1' });
      expect(result.tabs).toEqual([
        { id: 't1', slug: 'offers', name: 'Offers' },
      ]);
      expect(result.variants).toEqual([{ id: 'v1', name: 'Basic', tabs: [] }]);
      expect(result.packages).toEqual([{ id: 'p1' }]);
    });

    it('throws when the service does not exist', async () => {
      prisma.service.findUnique.mockResolvedValue(null);
      await expect(service.getMobileService('missing')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });
});
