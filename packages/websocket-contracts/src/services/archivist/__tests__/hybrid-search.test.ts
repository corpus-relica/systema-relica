import {
  HYBRID_SEARCH_MAX_LIMIT,
  HybridSearchHitSchema,
  HybridSearchMessageSchema,
  SearchActions,
} from '../search';
import {
  HybridSearchRequestSchema,
  PortalUserActions,
} from '../../portal/user-actions';

// #959: a ranked search for things by any of their names.
describe('search:hybrid contract', () => {
  const hit = {
    uid: 790262,
    name: 'location',
    matchedName: 'locality',
    matchedVia: 1981,
    nature: 'kind',
    category: 'aspect',
    definition: 'is a(n) …',
    parents: [{ uid: 790229, name: 'aspect', via: 1146 }],
    score: 0.83,
    sources: { trgm: 0.83 },
  };

  it('is a new action next to search:general', () => {
    expect(SearchActions.HYBRID).toBe('search:hybrid');
    expect(SearchActions.GENERAL).toBe('search:general');
    expect(PortalUserActions.HYBRID_SEARCH).toBe('user:hybridSearch');
  });

  it('accepts a hit with its own name, the matched name and what it is', () => {
    expect(HybridSearchHitSchema.safeParse(hit).success).toBe(true);
  });

  it('accepts a hit with no definition, no parents and no score from a retriever', () => {
    expect(
      HybridSearchHitSchema.safeParse({
        ...hit,
        definition: '',
        parents: [],
        sources: {},
      }).success,
    ).toBe(true);
  });

  it.each([
    ['no definition field', { definition: undefined }],
    ['no parents field', { parents: undefined }],
    [
      'a parent with no relation',
      { parents: [{ uid: 790229, name: 'aspect' }] },
    ],
    ['an unknown nature', { nature: 'value' }],
    ['an unknown category', { category: 'thing' }],
    ['a relation name in matchedVia', { matchedVia: 'is a synonym of' }],
  ])('refuses a hit with %s', (_label, change) => {
    expect(HybridSearchHitSchema.safeParse({ ...hit, ...change }).success).toBe(
      false,
    );
  });

  it("takes search:general's filter and the values of one kind", () => {
    expect(
      HybridSearchMessageSchema.safeParse({
        query: 'green',
        filter: { type: 'constraint', uid: 790229, exclude: [970002] },
        valuesOf: 550003,
        limit: 20,
        visibleCollections: [1049],
      }).success,
    ).toBe(true);
  });

  it.each([
    ['a limit above the maximum', { limit: HYBRID_SEARCH_MAX_LIMIT + 1 }],
    ['a zero limit', { limit: 0 }],
    ['a string valuesOf', { valuesOf: '550003' }],
    ['an untyped filter', { filter: { uid: 790229 } }],
    ['no collections', { visibleCollections: undefined }],
  ])('refuses %s', (_label, change) => {
    expect(
      HybridSearchMessageSchema.safeParse({
        query: 'green',
        visibleCollections: [1049],
        ...change,
      }).success,
    ).toBe(false);
  });

  it("leaves Portal's request without collections: the session supplies them", () => {
    const parsed = HybridSearchRequestSchema.safeParse({
      userId: 36,
      query: 'car',
      visibleCollections: [1],
    });
    expect(parsed.success).toBe(true);
    expect(parsed.success && 'visibleCollections' in parsed.data).toBe(false);
  });
});
