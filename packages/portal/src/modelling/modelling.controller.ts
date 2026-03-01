import { Controller, Get, Param, ParseIntPipe } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ModellingService } from './modelling.service';

/**
 * ModellingController — REST endpoints for Viewfinder workflow UI.
 *
 * Routes match the CCClient expectations in the Viewfinder frontend.
 * All routes use GET (matching legacy Clojure API surface).
 */
@ApiTags('Modelling')
@Controller('modelling')
export class ModellingController {
  constructor(private readonly modellingService: ModellingService) {}

  @Get('workflows')
  async listWorkflows() {
    return this.modellingService.listWorkflows();
  }

  @Get('state')
  async getState() {
    return this.modellingService.getWorkflowState();
  }

  @Get('workflow/init/:id')
  async initWorkflow(@Param('id') id: string) {
    return this.modellingService.initWorkflow(id);
  }

  @Get('workflow/increment/:id')
  async incrementStep(@Param('id') id: string) {
    return this.modellingService.incrementStep(id);
  }

  @Get('workflow/decrement/:id')
  async decrementStep(@Param('id') id: string) {
    return this.modellingService.decrementStep(id);
  }

  @Get('workflow/setValue/:key/:value')
  async setValue(
    @Param('key') key: string,
    @Param('value') value: string,
  ) {
    return this.modellingService.setValue(key, value);
  }

  @Get('workflow/setKGValue/:key/:uid/:value')
  async setKGValue(
    @Param('key') key: string,
    @Param('uid', ParseIntPipe) uid: number,
    @Param('value') value: string,
  ) {
    return this.modellingService.setKGValue(key, uid, value);
  }

  @Get('workflow/validate')
  async validate() {
    return this.modellingService.validate();
  }

  @Get('workflow/finalize')
  async finalize() {
    return this.modellingService.finalize();
  }

  @Get('workflow/pop')
  async pop() {
    return this.modellingService.pop();
  }

  @Get('workflow/branch/:fieldId/:workflowId')
  async branch(
    @Param('fieldId') fieldId: string,
    @Param('workflowId') workflowId: string,
  ) {
    return this.modellingService.branch(fieldId, workflowId);
  }
}
