import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../../common/decorators';
import { zodPipe } from '../../common/zod.pipe';
import { paginationQuerySchema } from '@serein/shared';
import { z } from 'zod';
import { AuditService } from './audit.service';

const auditQuerySchema = paginationQuerySchema.extend({
  entityType: z.string().trim().max(60).optional(),
  action: z.string().trim().max(80).optional(),
});

@ApiTags('Admin · Audit logs')
@ApiBearerAuth()
@Controller('admin/audit-logs')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions('audit:read')
  list(@Query(zodPipe(auditQuerySchema)) query: z.infer<typeof auditQuerySchema>) {
    return this.audit.list(query);
  }
}
