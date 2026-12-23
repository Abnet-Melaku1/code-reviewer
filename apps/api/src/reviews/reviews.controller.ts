import { Controller, Get, Header, HttpCode, Inject, Param, ParseIntPipe, Post } from '@nestjs/common';
import { ReviewsService } from './reviews.service.js';

@Controller('api/v1')
export class ReviewsController {
  constructor(@Inject(ReviewsService) private readonly reviews: ReviewsService) {}

  @Get('repositories/:id/pulls')
  listPulls(@Param('id', ParseIntPipe) id: number) {
    return this.reviews.listPulls(id);
  }

  @Get('pulls/:id/diff')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  getDiff(@Param('id', ParseIntPipe) id: number) {
    return this.reviews.getDiff(id);
  }

  @Get('pulls/:id/reviews')
  listReviews(@Param('id', ParseIntPipe) id: number) {
    return this.reviews.listReviews(id);
  }

  @Post('pulls/:id/reviews')
  create(@Param('id', ParseIntPipe) id: number) {
    return this.reviews.requestRun(id);
  }

  @Get('reviews/:id')
  get(@Param('id', ParseIntPipe) id: number) {
    return this.reviews.getReview(id);
  }

  @Get('reviews/:id/comments')
  listComments(@Param('id', ParseIntPipe) id: number) {
    return this.reviews.listComments(id);
  }

  @Post('reviews/:id/rerun')
  @HttpCode(202)
  rerun(@Param('id', ParseIntPipe) id: number) {
    return this.reviews.rerun(id);
  }

  @Post('reviews/:id/post')
  @HttpCode(200)
  post(@Param('id', ParseIntPipe) id: number) {
    return this.reviews.post(id);
  }
}
