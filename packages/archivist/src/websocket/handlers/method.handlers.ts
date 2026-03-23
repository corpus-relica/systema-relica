import { Injectable, Logger } from '@nestjs/common';
import { Socket } from 'socket.io';
import { MethodRuntimeService } from '../../method-runtime/method-runtime.service';

@Injectable()
export class MethodHandlers {
  private readonly logger = new Logger(MethodHandlers.name);

  constructor(
    private readonly methodRuntimeService: MethodRuntimeService,
  ) {}

  async handleMethodInvoke(data: any, client: Socket) {
    const { entityUid, methodName, params } = data;
    const visibleCollections = data.visibleCollections || [];
    const defaultCollectionId = data.defaultCollectionId ?? null;
    const collectionUid = data.collectionUid ?? undefined;

    if (!entityUid) {
      throw new Error('entityUid is required for method:invoke');
    }
    if (!methodName) {
      throw new Error('methodName is required for method:invoke');
    }

    return this.methodRuntimeService.invoke(
      entityUid,
      methodName,
      params || {},
      visibleCollections,
      defaultCollectionId,
      collectionUid,
    );
  }

  async handleMethodList(data: any, client: Socket) {
    const { entityUid } = data;
    const visibleCollections = data.visibleCollections || [];

    if (!entityUid) {
      throw new Error('entityUid is required for method:list');
    }

    const methods = await this.methodRuntimeService.listMethods(
      entityUid,
      visibleCollections,
    );

    return { entityUid, methods };
  }

  async handleMethodResolve(data: any, client: Socket) {
    const { entityUid, methodName } = data;
    const visibleCollections = data.visibleCollections || [];

    if (!entityUid) {
      throw new Error('entityUid is required for method:resolve');
    }
    if (!methodName) {
      throw new Error('methodName is required for method:resolve');
    }

    return this.methodRuntimeService.resolve(
      entityUid,
      methodName,
      visibleCollections,
    );
  }
}
