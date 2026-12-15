import 'reflect-metadata';
import serverless from 'serverless-http';
import { createNestApp } from './bootstrap';

let handlerPromise: Promise<ReturnType<typeof serverless>> | null = null;

async function getHandler(): Promise<ReturnType<typeof serverless>> {
  if (!handlerPromise) {
    handlerPromise = (async () => {
      const app = await createNestApp({ init: true, docs: process.env.API_DOCS === 'true' });
      const instance = app.getHttpAdapter().getInstance();
      return serverless(instance, { binary: ['image/*', 'application/pdf'] });
    })();
  }
  return handlerPromise;
}

/**
 * Lambda-compatible handler used by the Netlify Function at /api/*.
 * The NestJS app is created once per warm function instance.
 */
export const handler = async (event: unknown, context: unknown): Promise<unknown> => {
  try {
    const handle = await getHandler();
    return await handle(event as object, context as object);
  } catch (error) {
    handlerPromise = null;
    throw error;
  }
};
