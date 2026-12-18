import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { reviewAdminQuerySchema, reviewModerationSchema, type ReviewAdminQuery, type ReviewModerationInput } from '@serein/shared';
import { CurrentUser, RequirePermissions } from '../../common/decorators';
import type { AuthUser } from '../../common/types';
import { zodPipe } from '../../common/zod.pipe';
import { ReviewsService } from './reviews.service';

@ApiTags('Admin · Reviews')
@ApiBearerAuth()
@Controller('admin')
export class ReviewsAdminController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get('reviews')
  @RequirePermissions('settings:read')
  list(@Query(zodPipe(reviewAdminQuerySchema)) query: ReviewAdminQuery) {
    return this.reviews.listAdmin(query);
  }

  @Patch('reviews/:id')
  @RequirePermissions('settings:read')
  moderate(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zodPipe(reviewModerationSchema)) input: ReviewModerationInput,
  ) {
    return this.reviews.moderate(user, id, input.status);
  }

  @Delete('reviews/:id')
  @RequirePermissions('settings:read')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.reviews.remove(id);
  }
}
