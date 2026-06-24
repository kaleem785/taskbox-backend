import { INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';

/**
 * Routing + request-validation config shared by the production bootstrap
 * (`main.ts`) and the e2e tests, so tests exercise the same paths and
 * validation behaviour as production.
 *
 * Global guards (`JwtAuthGuard`, `RolesGuard`, `ThrottlerGuard`), the exception
 * filter, and the response interceptor are registered in `AppModule` via
 * `APP_GUARD` / `APP_FILTER` / `APP_INTERCEPTOR`, so they apply automatically in
 * both contexts and are intentionally not repeated here.
 */
export function setupApp(app: INestApplication): void {
  // API routes live under /api/v1; health probes stay un-prefixed for infra
  // (the HealthController is also VERSION_NEUTRAL).
  app.setGlobalPrefix('api', {
    exclude: ['health', 'health/live', 'health/ready'],
  });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
}
