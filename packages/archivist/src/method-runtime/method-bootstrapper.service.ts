import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { MethodRegistry } from './method-registry';
import {
  addQualifiedAspectMethod,
  addQuantitativeAspectMethod,
  connectMethod,
  makePartOfMethod,
  putInMethod,
  locateMethod,
  addParticipantMethod,
  createKindMethods,
  createMethod,
  disconnectMethod,
  removePartMethod,
  takeOutMethod,
  removeParticipantMethod,
  removeAspectMethod,
  createEventMethod,
} from './methods';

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

    this.registry.register(addQualifiedAspectMethod);
    this.registry.register(addQuantitativeAspectMethod);
    this.registry.register(connectMethod);
    this.registry.register(makePartOfMethod);
    this.registry.register(putInMethod);
    this.registry.register(locateMethod);
    this.registry.register(addParticipantMethod);
    for (const method of createKindMethods) {
      this.registry.register(method);
    }
    this.registry.register(createMethod);
    this.registry.register(disconnectMethod);
    this.registry.register(removePartMethod);
    this.registry.register(takeOutMethod);
    this.registry.register(removeParticipantMethod);
    this.registry.register(removeAspectMethod);
    this.registry.register(createEventMethod);

    this.logger.log('Method registration complete');
  }
}
