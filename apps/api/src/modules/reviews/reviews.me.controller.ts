import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { reviewCreateSchema, reviewPatchSchema, type ReviewCreateInput, type ReviewPatchInput } from '@serein/shared';
import { CurrentUser } from '../../common/decorators';
import type { AuthUser } from '../../common/types';
import { zodPipe } from '../../common/zod.pipe';
import { ReviewsService } from './reviews.service';

@ApiTags('Me · Reviews')
@Controller('me/reviews')
export class ReviewsMeController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  listMine(@CurrentUser() user: AuthUser) {
    return this.reviews.listMine(user);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body(zodPipe(reviewCreateSchema)) input: ReviewCreateInput) {
    return this.reviews.createForUser(user, input);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zodPipe(reviewPatchSchema)) patch: ReviewPatchInput,
  ) {
    return this.reviews.updateOwn(user, id, patch);
  }
}
