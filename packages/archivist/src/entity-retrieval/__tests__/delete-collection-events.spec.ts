import { EntityRetrievalService } from '../entity-retrieval.service';
import { DeletionEventBus } from '../../events/deletion-event-bus.service';

/**
 * #1050: a collection teardown announces every fact it deleted, once, after
 * COMMIT. Every mode deletes the collection's own classification (1225);
 * delete_facts also deletes the collection's facts and its membership facts.
 */
describe('EntityRetrievalService.deleteCollection deletion event (#1050)', () => {
  const COLLECTION = 1_000_000_500;
  const row = (fact_uid: number, rel_type_uid: number) => ({
    fact_uid: String(fact_uid),
    lh_object_uid: String(COLLECTION),
    rel_type_uid: String(rel_type_uid),
    rh_object_uid: '4',
  });
  const classification = row(1, 1225);
  const collectionFacts = [row(2, 5138), row(3, 1146)];
  const membership = [row(4, 1227)];

  let log: string[];
  let events: any[];
  let client: { query: jest.Mock; release: jest.Mock };
  let service: EntityRetrievalService;

  const respond = async (sql: string) => {
    if (/^\s*SELECT lh_object_name/.test(sql)) return { rows: [{ name: 'c' }] };
    if (/COUNT\(\*\)/.test(sql)) return { rows: [{ affectedCount: '2' }] };
    if (/DELETE FROM facts\s+WHERE collection_uid/.test(sql))
      return { rows: collectionFacts };
    if (/IN \(1227, 4730\)/.test(sql)) return { rows: membership };
    if (/rel_type_uid = 1225/.test(sql)) return { rows: [classification] };
    return { rows: [] };
  };

  beforeEach(() => {
    log = [];
    events = [];
    client = {
      query: jest.fn(async (sql: string) => {
        if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) log.push(sql);
        return respond(sql);
      }),
      release: jest.fn(),
    };
    const bus = new DeletionEventBus();
    bus.onFactsDeleted((event) => {
      log.push('event');
      events.push(event);
    });
    service = new EntityRetrievalService(
      { reconcile: jest.fn(async () => log.push('reconcile')) } as any,
      { getClient: jest.fn().mockResolvedValue(client) } as any,
      {} as any,
      bus,
    );
  });

  it.each(['clear', 'move_to_default'] as const)(
    '%s: announces the collection classification it deleted',
    async (mode) => {
      const result = await service.deleteCollection(COLLECTION, mode);

      expect(result.success).toBe(true);
      expect(log).toEqual(['BEGIN', 'COMMIT', 'reconcile', 'event']);
      expect(events).toHaveLength(1);
      expect(events[0].fact_uids).toEqual([1]);
    },
  );

  it('delete_facts: announces the collection facts, memberships and classification in one event', async () => {
    await service.deleteCollection(COLLECTION, 'delete_facts');

    expect(log).toEqual(['BEGIN', 'COMMIT', 'reconcile', 'event']);
    expect(events).toHaveLength(1);
    expect(events[0].fact_uids).toEqual([2, 3, 4, 1]);
    expect(events[0].deletedFacts[0]).toEqual({
      fact_uid: 2,
      lh_object_uid: COLLECTION,
      rel_type_uid: 5138,
      rh_object_uid: 4,
    });
  });

  it('announces nothing when the teardown rolls back', async () => {
    client.query.mockImplementation(async (sql: string) => {
      if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) log.push(sql);
      if (/rel_type_uid = 1225\s+RETURNING/.test(sql)) throw new Error('boom');
      return respond(sql);
    });

    const result = await service.deleteCollection(COLLECTION, 'delete_facts');

    expect(result.success).toBe(false);
    expect(log).toEqual(['BEGIN', 'ROLLBACK']);
    expect(events).toEqual([]);
  });

  it('announces nothing for a collection that does not exist', async () => {
    client.query.mockImplementation(async (sql: string) => {
      if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) log.push(sql);
      return { rows: [] };
    });

    const result = await service.deleteCollection(COLLECTION, 'clear');

    expect(result.success).toBe(false);
    expect(events).toEqual([]);
  });
});
