import { Controller, Get, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentUser, RequirePermissions } from '../../common/decorators';
import type { AuthUser } from '../../common/types';
import { zodPipe } from '../../common/zod.pipe';
import { DashboardService } from './dashboard.service';
import { REPORT_TYPES, ReportsService } from './reports.service';

const dateFilter = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();
const dashboardQuery = z.object({ from: dateFilter, to: dateFilter });
const reportQuery = z.object({
  type: z.enum(REPORT_TYPES).default('overview'),
  from: dateFilter,
  to: dateFilter,
});

@ApiTags('Admin · Dashboard & reports')
@ApiBearerAuth()
@Controller('admin')
export class ReportsController {
  constructor(
    private readonly dashboard: DashboardService,
    private readonly reports: ReportsService,
  ) {}

  @Get('dashboard')
  @RequirePermissions('dashboard:read')
  overview(@CurrentUser() user: AuthUser, @Query(zodPipe(dashboardQuery)) query: z.infer<typeof dashboardQuery>) {
    return this.dashboard.overview(user, query.from, query.to);
  }

  @Get('reports')
  @RequirePermissions('reports:read')
  report(@CurrentUser() user: AuthUser, @Query(zodPipe(reportQuery)) query: z.infer<typeof reportQuery>) {
    return this.reports.report(user, query.type, query.from, query.to);
  }

  @Get('reports/export')
  @RequirePermissions('reports:read')
  async export(
    @CurrentUser() user: AuthUser,
    @Query(zodPipe(reportQuery)) query: z.infer<typeof reportQuery>,
    @Res() res: Response,
  ) {
    const { filename, csv } = await this.reports.exportCsv(user, query.type, query.from, query.to);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(csv);
  }
}
