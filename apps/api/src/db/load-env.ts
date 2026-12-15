import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/** Loads the repository .env for standalone scripts (migrate, seed, reset). */
export function loadEnv(): void {
  if (process.env.SEREIN_ENV_LOADED === 'true') return;
  const candidates = [resolve(process.cwd(), '../../.env'), resolve(process.cwd(), '.env')];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      process.env.SEREIN_ENV_LOADED = 'true';
      return;
    }
  }
}
