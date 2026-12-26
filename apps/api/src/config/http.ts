import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { toNodeHandler } from 'better-auth/node';
import express from 'express';

import { AuthService } from '../auth/auth.service.js';

export function configureHttp(app: INestApplication) {
  const config = app.get(ConfigService);
  const authService = app.get(AuthService);
  const expressApp = app.getHttpAdapter().getInstance() as express.Express;

  app.enableCors({
    origin: config.getOrThrow<string>('WEB_ORIGIN'),
    credentials: true,
  });

  expressApp.all(/^\/api\/auth(?:\/.*)?$/, toNodeHandler(authService.auth));

  expressApp.use(
    [
      '/operations',
      '/staff/account',
      '/whatsapp/conversations',
      '/whatsapp/review',
      '/whatsapp/outbound-messages',
    ],
    (_request, response, next) => {
      response.setHeader('Cache-Control', 'private, no-store');
      next();
    },
  );

  // WhatsApp signatures cover the original body bytes.
  expressApp.use(
    '/webhooks/whatsapp',
    express.raw({
      type: 'application/json',
      limit: '1mb',
      inflate: false,
    }),
  );

  expressApp.put(
    '/staff/account/avatar',
    express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '2mb', inflate: false }),
  );
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
}
