import { Global, Inject, Injectable, Logger, Module, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

export const REDIS = Symbol('REDIS');

@Injectable()
export class CacheService implements OnApplicationShutdown {
  private readonly logger = new Logger(CacheService.name);
  private available = true;

  constructor(@Inject(REDIS) private readonly redis: Redis | null) {}

  async get<T>(key: string): Promise<T | null> {
    if (!this.redis || !this.available) return null;
    try {
      const raw = await this.redis.get(key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch (error) {
      this.available = false;
      this.logger.warn(`Redis cache read failed; serving uncached. ${(error as Error).message}`);
      return null;
    }
  }

  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    if (!this.redis || !this.available) return;
    try {
      await this.redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch (error) {
      this.available = false;
      this.logger.warn(`Redis cache write failed; continuing uncached. ${(error as Error).message}`);
    }
  }

  async del(...keys: string[]): Promise<void> {
    if (!this.redis || !this.available || keys.length === 0) return;
    try {
      await this.redis.del(...keys);
    } catch (error) {
      this.available = false;
      this.logger.warn(`Redis cache invalidation failed. ${(error as Error).message}`);
    }
  }

  async ping(): Promise<'up' | 'down' | 'disabled'> {
    if (!this.redis) return 'disabled';
    try {
      return (await this.redis.ping()) === 'PONG' ? 'up' : 'down';
    } catch {
      return 'down';
    }
  }

  onApplicationShutdown(): void {
    this.redis?.disconnect();
  }
}

@Global()
@Module({
  providers: [
    {
      provide: REDIS,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const url = config.get<string>('REDIS_URL');
        if (!url) return null;
        const client = new Redis(url, {
          maxRetriesPerRequest: 2,
          enableOfflineQueue: false,
          lazyConnect: false,
          retryStrategy: (times) => Math.min(times * 250, 3000),
        });
        client.on('error', () => {
          /* errors are surfaced through command failures and logged once by CacheService */
        });
        return client;
      },
    },
    CacheService,
  ],
  exports: [REDIS, CacheService],
})
export class CacheModule {}
