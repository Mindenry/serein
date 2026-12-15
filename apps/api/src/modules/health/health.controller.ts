import { Controller, Get, Inject, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { sql } from 'drizzle-orm';
import type { Response } from 'express';
import { CacheService } from '../../common/cache.service';
import { Public } from '../../common/decorators';
import { DB } from '../../db/client';
import type { Database } from '../../db/client';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly cache: CacheService,
  ) {}

  @Public()
  @Get()
  live() {
    return {
      status: 'ok',
      service: 'serein-api',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }

  @Public()
  @Get('ready')
  async ready(@Res({ passthrough: true }) res: Response) {
    let database: 'up' | 'down' = 'down';
    try {
      await this.db.execute(sql`SELECT 1`);
      database = 'up';
    } catch {
      database = 'down';
    }
    const redisUp = await this.cache.ping();
    const ready = database === 'up' && redisUp;
    res.status(ready ? 200 : 503);
    return {
      status: ready ? 'ready' : 'not_ready',
      checks: { database, redis: redisUp ? 'up' : 'down' },
      timestamp: new Date().toISOString(),
    };
  }
}
