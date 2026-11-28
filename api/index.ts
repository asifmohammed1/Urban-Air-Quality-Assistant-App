import { createBaseExpressApp } from '../src/server/appFactory.ts';

const app = createBaseExpressApp({ mountRootAlias: true });

export default app;
