import { AdapterError, Fetch } from '../../search-eval/adapters/adapter';
import {
  hybridHits,
  portalHybridAdapter,
} from '../../search-eval/adapters/portal-hybrid';

/** #959: the portal-hybrid adapter (search-eval/adapters). */
const answer = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 300, status, json: async () => body });

const hit = (uid: number, name: string, matchedName = name, via = 1146) => ({
  uid,
  name,
  matchedName,
  matchedVia: via,
  nature: 'kind',
  category: 'physical-object',
  definition: '',
  score: 1,
  sources: { trgm: 1 },
});

describe('search eval portal-hybrid adapter', () => {
  it('scores the hits in the order given', () => {
    expect(
      hybridHits([
        hit(670024, 'car'),
        hit(790262, 'location', 'locality', 1981),
      ]),
    ).toEqual([
      {
        uid: 670024,
        name: 'car',
        matchedName: 'car',
        matchedVia: 1146,
        rank: 1,
      },
      {
        uid: 790262,
        name: 'location',
        matchedName: 'locality',
        matchedVia: 1981,
        rank: 2,
      },
    ]);
  });

  it('is a trigram-stage adapter', () => {
    const adapter = portalHybridAdapter(() => answer(200, {}), 'T');
    expect(adapter).toMatchObject({ name: 'portal-hybrid', stage: 'trigram' });
  });

  it('sends the query, the window, the filter and valuesOf natively, signed in', async () => {
    const calls: { url: string; auth?: string }[] = [];
    const fetchFn: Fetch = (url, init) => {
      calls.push({ url, auth: init?.headers?.authorization });
      return answer(200, { hits: [] });
    };
    const adapter = portalHybridAdapter(fetchFn, 'T0KEN', 'http://portal');
    await adapter.search({
      query: 'heat exch',
      filter: { type: 'constraint', uid: 730044 },
      limit: 100,
    });
    await adapter.search({ query: 'green', valuesOf: 550003, limit: 100 });

    const first = new URL(calls[0].url);
    expect(first.pathname).toBe('/generalSearch/hybrid');
    expect(first.searchParams.get('query')).toBe('heat exch');
    expect(first.searchParams.get('limit')).toBe('100');
    expect(JSON.parse(first.searchParams.get('filter'))).toEqual({
      type: 'constraint',
      uid: 730044,
    });
    expect(first.searchParams.has('valuesOf')).toBe(false);
    expect(calls[0].auth).toBe('Bearer T0KEN');

    const second = new URL(calls[1].url);
    expect(second.searchParams.get('valuesOf')).toBe('550003');
    expect(second.searchParams.has('filter')).toBe(false);
  });

  it.each([
    ['an HTTP error', answer(500, {})],
    [
      'success:false with HTTP 200',
      answer(200, { success: false, error: 'x' }),
    ],
    ['an answer with no hits list', answer(200, { facts: [] })],
  ])('treats %s as an error, never an empty answer', async (_label, reply) => {
    const adapter = portalHybridAdapter(() => reply, 'T');
    await expect(adapter.search({ query: 'car', limit: 10 })).rejects.toThrow(
      AdapterError,
    );
  });

  it('treats an unreachable Portal as an error', async () => {
    const adapter = portalHybridAdapter(
      () => Promise.reject(new Error('ECONNREFUSED')),
      'T',
    );
    await expect(adapter.search({ query: 'car', limit: 10 })).rejects.toThrow(
      'Portal unreachable',
    );
  });
});
