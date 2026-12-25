import { createConventionSchema, createRepositorySchema, updateConventionSchema, updateRepositorySchema } from '@codereviewer/shared';
import { Body, Controller, Get, HttpCode, Inject, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import type { z } from 'zod';
import { ZodPipe } from '../core/zod.pipe.js';
import { RepositoriesService } from './repositories.service.js';

@Controller('api/v1/repositories')
export class RepositoriesController {
  constructor(@Inject(RepositoriesService) private readonly repositories: RepositoriesService) {}

  @Get()
  list() {
    return this.repositories.list();
  }

  @Post()
  create(@Body(new ZodPipe(createRepositorySchema)) body: z.output<typeof createRepositorySchema>) {
    return this.repositories.create(body);
  }

  @Get(':id')
  get(@Param('id', ParseIntPipe) id: number) {
    return this.repositories.get(id);
  }

  @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(updateRepositorySchema)) body: z.output<typeof updateRepositorySchema>) {
    return this.repositories.setPosting(id, body.posting_enabled);
  }

  @Post(':id/reindex')
  @HttpCode(202)
  reindex(@Param('id', ParseIntPipe) id: number) {
    return this.repositories.reindex(id);
  }

  @Get(':id/index')
  indexStats(@Param('id', ParseIntPipe) id: number) {
    return this.repositories.indexStats(id);
  }

  @Get(':id/conventions')
  listConventions(@Param('id', ParseIntPipe) id: number) {
    return this.repositories.listConventions(id);
  }

  @Post(':id/conventions')
  addConvention(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(createConventionSchema)) body: z.output<typeof createConventionSchema>) {
    return this.repositories.addConvention(id, body);
  }

  @Patch(':id/conventions/:conventionId')
  updateConvention(
    @Param('id', ParseIntPipe) id: number,
    @Param('conventionId', ParseIntPipe) conventionId: number,
    @Body(new ZodPipe(updateConventionSchema)) body: z.output<typeof updateConventionSchema>,
  ) {
    return this.repositories.setConventionActive(id, conventionId, body.active);
  }
}
