import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';

/**
 * Fail fast in production if critical secrets are missing, so the API never
 * silently falls back to the development defaults baked into the code.
 */
function assertProductionSecrets() {
  if (process.env.NODE_ENV !== 'production') return;
  const required = ['DATABASE_URL', 'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'QR_HMAC_SECRET', 'FIELD_ENCRYPTION_KEY'];
  const missing = required.filter((k) => !process.env[k]);
  if (missing.length) {
    throw new Error(`Missing required production environment variables: ${missing.join(', ')}`);
  }
}

/**
 * CORS_ORIGIN is a comma-separated list. Entries may contain `*` wildcards
 * (e.g. `https://deropay-*.vercel.app`) to allow Vercel preview deployments.
 */
function buildCorsOrigins(): (string | RegExp)[] {
  const raw = process.env.CORS_ORIGIN || 'http://localhost:3000';
  return raw
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean)
    .map((o) =>
      o.includes('*')
        ? new RegExp(`^${o.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[a-z0-9-]+')}$`)
        : o,
    );
}

async function bootstrap() {
  assertProductionSecrets();
  const app = await NestFactory.create(AppModule);

  // Render/Vercel sit behind a proxy; trust it so req.ip reflects the real client.
  app.getHttpAdapter().getInstance().set('trust proxy', 1);

  app.use(helmet());
  app.enableCors({
    origin: buildCorsOrigins(),
    credentials: true,
  });

  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: false,
    }),
  );

  const swaggerConfig = new DocumentBuilder()
    .setTitle('DeroPay MFS Platform API')
    .setDescription('Centralized Mobile Financial Services REST API with Double-Entry Ledger')
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();
  const doc = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, doc);

  // Render injects PORT; APP_PORT is kept for local/Docker setups.
  const port = Number(process.env.PORT || process.env.APP_PORT) || 4000;
  await app.listen(port, '0.0.0.0');
  console.log(`DeroPay API listening on port ${port} — /api/v1 (Docs: /api/docs)`);
}

bootstrap();
