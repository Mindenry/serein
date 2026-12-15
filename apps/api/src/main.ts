import { ConfigService } from '@nestjs/config';
import { createNestApp } from './bootstrap';
import { StructuredLogger } from './common/logger';

async function bootstrap(): Promise<void> {
  const app = await createNestApp({ init: false, docs: true });
  const config = app.get(ConfigService);
  const prefix = config.get<string>('API_PREFIX') ?? 'api/v1';
  const port = Number(config.get('API_PORT') ?? 3001);
  await app.listen(port, '0.0.0.0');
  new StructuredLogger().log(
    JSON.stringify({ event: 'api.started', port, prefix, docs: '/api/docs', env: config.get('NODE_ENV') }),
    'Bootstrap',
  );
}

void bootstrap();
