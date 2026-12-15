import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { StructuredLogger } from './common/logger';

/**
 * Builds and configures the NestJS application. Shared by the standalone server
 * (main.ts) and the Netlify Function entry point (serverless.ts).
 */
export async function createNestApp(options: { init?: boolean; docs?: boolean } = {}): Promise<INestApplication> {
  const { init = true, docs = true } = options;
  const app = await NestFactory.create(AppModule, { logger: new StructuredLogger(), bodyParser: true });
  const config = app.get(ConfigService);
  const prefix = config.get<string>('API_PREFIX') ?? 'api/v1';
  const webOrigin = config.get<string>('WEB_ORIGIN') ?? 'http://localhost:3000';

  app.setGlobalPrefix(prefix);
  app.use(cookieParser());
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.enableCors({
    origin: webOrigin.split(',').map((origin) => origin.trim()),
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'Idempotency-Key', 'X-Requested-With'],
    exposedHeaders: ['Content-Disposition'],
  });
  app.enableShutdownHooks();

  if (docs) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('SEREIN API')
      .setDescription(
        'Premium beauty & wellness commerce and booking API. Authentication uses httpOnly cookies (`serein_access`, `serein_refresh`) plus double-submit CSRF (`serein_csrf` cookie + `X-CSRF-Token` header). Payment endpoints are DEMO / SANDBOX only.',
      )
      .setVersion('1.0.0')
      .addCookieAuth('serein_access')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document, { jsonDocumentUrl: 'api/docs-json' });
  }

  if (init) await app.init();
  return app;
}
