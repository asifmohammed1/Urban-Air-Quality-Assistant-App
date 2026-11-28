import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { createApiRouter, type ApiRouterOptions } from './routes.ts';

function jsonSyntaxErrorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  if (
    err instanceof SyntaxError &&
    'status' in err &&
    (err as { status?: number }).status === 400
  ) {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }
  next(err);
}

/** Creates a hardened Express application configured with security headers, JSON limits, and API routes. */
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
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    next();
  });

  app.use(express.json({ limit: '256kb' }));
  app.use(jsonSyntaxErrorHandler);

  const apiRouter = createApiRouter(options.routerOptions);
  app.use('/api', apiRouter);
  if (options.mountRootAlias) {
    app.use('/', apiRouter);
  }

  return app;
}
