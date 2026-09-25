import {
  DeleteScope,
  UPDATE_DENIED_MESSAGE,
} from '@relica/websocket-contracts';
import { EntityRetrievalService } from '../entity-retrieval.service';
import { EntityHandlers } from '../../websocket/handlers/entity.handlers';

/**
 * #1072: collection update (rename / redescribe) applies its rules here, at
 * the data. The scope only describes the caller:
 * - a caller may rename their own default collection;
 * - an admin may rename any collection they can see;
 * - the collection's 1225, which can sit in another collection or be global,
 *   must be allowed on its own stored collection too;
 * - system collections are refused for everyone.
 */
const OWN_DEFAULT = 500;
const PUBLIC = 600;
const HIDDEN = 700;

const userScope: DeleteScope = {
  visibleCollections: [OWN_DEFAULT, PUBLIC],
  writableCollections: [OWN_DEFAULT],
  isAdmin: false,
};
const adminScope: DeleteScope = { ...userScope, isAdmin: true };

describe('EntityRetrievalService.updateCollection — caller scope (#1072)', () => {
  let client: { query: jest.Mock; release: jest.Mock };
  let getClient: jest.Mock;
  let service: EntityRetrievalService;
  let classification: any[];

  const statements = () => client.query.mock.calls.map(([sql]) => sql);
  const updates = () =>
    statements().filter((sql: string) => /^\s*UPDATE/.test(sql));

  const rename = (uid: number, scope: DeleteScope | null) =>
    service.updateCollection(uid, 'New name', 'New description', scope);

  beforeEach(() => {
    classification = [{ fact_uid: '1', collection_uid: OWN_DEFAULT }];
    client = {
      query: jest.fn(async (sql: string) => {
        if (/^\s*SELECT fact_uid, collection_uid/.test(sql))
          return { rows: classification };
        if (/^\s*UPDATE facts\s+SET lh_object_name/.test(sql))
          return { rows: classification };
        if (/^\s*UPDATE facts\s+SET collection_name/.test(sql))
          return { rows: [], rowCount: 3 };
        return { rows: [] };
      }),
      release: jest.fn(),
    };
    getClient = jest.fn().mockResolvedValue(client);
    service = new EntityRetrievalService(
      { reconcile: jest.fn() } as any,
      { getClient } as any,
      {} as any,
    );
  });

  it('lets a non-admin rename their own default collection', async () => {
    const result = await rename(OWN_DEFAULT, userScope);

    expect(result.success).toBe(true);
    expect(result.collection).toMatchObject({
      uid: OWN_DEFAULT,
      name: 'New name',
      updatedFactCount: 3,
    });
    expect(updates()).toHaveLength(2);
    expect(statements()).toContain('COMMIT');
  });

  it('refuses a non-admin any other visible collection, before any lookup', async () => {
    const result = await rename(PUBLIC, userScope);

    expect(result).toEqual({ success: false, error: UPDATE_DENIED_MESSAGE });
    expect(getClient).not.toHaveBeenCalled();
  });

  it('lets an admin rename a visible collection', async () => {
    classification = [{ fact_uid: '1', collection_uid: PUBLIC }];

    const result = await rename(PUBLIC, adminScope);

    expect(result.success).toBe(true);
    expect(updates()).toHaveLength(2);
  });

  it('refuses an admin a collection they cannot see', async () => {
    const result = await rename(HIDDEN, adminScope);

    expect(result.error).toBe(UPDATE_DENIED_MESSAGE);
    expect(getClient).not.toHaveBeenCalled();
  });

  it('refuses everyone the system collections', async () => {
    for (const uid of [1049, 970178]) {
      const result = await rename(uid, adminScope);
      expect(result.success).toBe(false);
      expect(result.error).toMatch(/system collections/);
    }
    expect(getClient).not.toHaveBeenCalled();
  });

  it('refuses when the classification sits in a collection the caller cannot see', async () => {
    classification = [{ fact_uid: '1', collection_uid: HIDDEN }];

    const result = await rename(PUBLIC, adminScope);

    expect(result.error).toBe(UPDATE_DENIED_MESSAGE);
    expect(updates()).toEqual([]);
    expect(statements()).toContain('ROLLBACK');
  });

  it('lets only an admin rename a collection whose classification is global', async () => {
    classification = [{ fact_uid: '1', collection_uid: null }];

    const denied = await rename(OWN_DEFAULT, userScope);
    expect(denied.error).toBe(UPDATE_DENIED_MESSAGE);
    expect(updates()).toEqual([]);

    const allowed = await rename(OWN_DEFAULT, adminScope);
    expect(allowed.success).toBe(true);
  });

  it('reports a missing collection to an allowed caller', async () => {
    classification = [];

    const result = await rename(OWN_DEFAULT, userScope);

    expect(result.success).toBe(false);
    expect(result.error).toBe(
      `Collection entity not found for UID ${OWN_DEFAULT}`,
    );
  });

  it('an internal (null) caller skips the caller rules', async () => {
    classification = [{ fact_uid: '1', collection_uid: HIDDEN }];

    const result = await rename(HIDDEN, null);

    expect(result.success).toBe(true);
  });
});

describe('EntityHandlers collection update (#1072)', () => {
  let handlers: EntityHandlers;
  let entityRetrievalService: { updateCollection: jest.Mock };

  beforeEach(() => {
    entityRetrievalService = { updateCollection: jest.fn() };
    handlers = new EntityHandlers(
      {} as any,
      entityRetrievalService as any,
      {} as any,
    );
  });

  it('rejects a payload without callerScope before touching the service', async () => {
    await expect(
      handlers.handleEntityCollectionUpdate(
        { uid: PUBLIC, name: 'x' } as any,
        {} as any,
      ),
    ).rejects.toThrow('callerScope is required');
    expect(entityRetrievalService.updateCollection).not.toHaveBeenCalled();
  });

  it('passes the scope through and reports success', async () => {
    entityRetrievalService.updateCollection.mockResolvedValue({
      success: true,
      collection: { uid: PUBLIC, name: 'x', updatedFactCount: 0 },
    });

    const response = await handlers.handleEntityCollectionUpdate(
      { uid: PUBLIC, name: ' x ', callerScope: adminScope },
      {} as any,
    );

    expect(entityRetrievalService.updateCollection).toHaveBeenCalledWith(
      PUBLIC,
      'x',
      undefined,
      adminScope,
    );
    expect(response.success).toBe(true);
  });

  it('throws a denial instead of reporting success', async () => {
    entityRetrievalService.updateCollection.mockResolvedValue({
      success: false,
      error: UPDATE_DENIED_MESSAGE,
    });

    await expect(
      handlers.handleEntityCollectionUpdate(
        { uid: PUBLIC, name: 'x', callerScope: userScope },
        {} as any,
      ),
    ).rejects.toThrow(UPDATE_DENIED_MESSAGE);
  });
});
