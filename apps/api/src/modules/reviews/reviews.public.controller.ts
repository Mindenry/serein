import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { ReviewListQuery } from '@serein/shared';
import { reviewListQuerySchema } from '@serein/shared';
import { Public } from '../../common/decorators';
import { zodPipe } from '../../common/zod.pipe';
import { ReviewsService } from './reviews.service';

@ApiTags('Public · Reviews')
@Controller('public')
export class ReviewsPublicController {
  constructor(private readonly reviews: ReviewsService) {}

  @Public()
  @Get('reviews')
  list(@Query(zodPipe(reviewListQuerySchema)) query: ReviewListQuery) {
    return this.reviews.listPublic(query);
  }
}
