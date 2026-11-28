import express, { type Express } from 'express';
import { createApiRouter, type ApiRouterOptions } from './routes.ts';

export function createBaseExpressApp(
  options: { mountRootAlias?: boolean; routerOptions?: ApiRouterOptions } = {}
): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(self)');
    next();
  });

  app.use(express.json({ limit: '256kb' }));

  const apiRouter = createApiRouter(options.routerOptions);
  app.use('/api', apiRouter);
  if (options.mountRootAlias) {
    app.use('/', apiRouter);
  }

  return app;
}
