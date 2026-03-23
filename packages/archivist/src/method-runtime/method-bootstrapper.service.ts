import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { MethodRegistry } from './method-registry';
import { addAspectMethod } from './methods';

/**
 * Registers all built-in method definitions at module startup.
 * Add new methods as one-liner register() calls in onModuleInit().
 */
@Injectable()
export class MethodBootstrapper implements OnModuleInit {
  private readonly logger = new Logger(MethodBootstrapper.name);

  constructor(private readonly registry: MethodRegistry) {}

  onModuleInit() {
    this.logger.log('Registering built-in methods...');

    this.registry.register(addAspectMethod);

    this.logger.log('Method registration complete');
  }
}
