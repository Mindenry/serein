import { Module } from '@nestjs/common';
import { ReviewsAdminController } from './reviews.admin.controller';
import { ReviewsMeController } from './reviews.me.controller';
import { ReviewsPublicController } from './reviews.public.controller';
import { ReviewsService } from './reviews.service';

@Module({
  controllers: [ReviewsPublicController, ReviewsMeController, ReviewsAdminController],
  providers: [ReviewsService],
  exports: [ReviewsService],
})
export class ReviewsModule {}
