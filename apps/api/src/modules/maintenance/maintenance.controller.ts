import { Controller, Headers, HttpCode, Post, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import { timingSafeEqual } from 'node:crypto';
import { Public } from '../../common/decorators';
import { MaintenanceService } from './maintenance.service';

/**
 * Runs the same housekeeping jobs that BullMQ schedules when Redis is available.
 * Serverless deployments call this from a scheduled Netlify Function.
 */
@ApiTags('Internal')
@Controller('internal')
export class MaintenanceController {
  constructor(
    private readonly maintenance: MaintenanceService,
    private readonly config: ConfigService,
  ) {}

  @Public()
  @Post('maintenance')
  @HttpCode(200)
  @ApiHeader({ name: 'x-maintenance-secret', required: true })
  async run(@Headers('x-maintenance-secret') secret: string | undefined) {
    const expected = this.config.get<string>('MAINTENANCE_SECRET') ?? '';
    if (!expected) {
      throw new UnauthorizedException({ code: 'MAINTENANCE_DISABLED', message: 'Maintenance endpoint is not configured.' });
    }
    const provided = Buffer.from(secret ?? '');
    const wanted = Buffer.from(expected);
    if (provided.length !== wanted.length || !timingSafeEqual(provided, wanted)) {
      throw new UnauthorizedException({ code: 'INVALID_MAINTENANCE_SECRET', message: 'Invalid maintenance secret.' });
    }
    return this.maintenance.runAll();
  }
}
