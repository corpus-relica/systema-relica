import type { EntityRef, OptionRef } from '@relica/types';
import type {
  SemanticQueryService as ISemanticQueryService,
  DraftModelSession,
  ProcedureFrame,
  QueryScope,
} from '../types/session-model.types';

// ---------------------------------------------------------------------------
// KG Query Delegate — the seam that #555 wires to Archivist
// ---------------------------------------------------------------------------

/**
 * Minimal interface for executing GEL queries against the knowledge graph.
 *
 * The clarity2 gateway adapter (#555) implements this by forwarding to
 * Archivist's WebSocket query endpoint. Tests inject a mock.
 */
export interface KGQueryDelegate {
  /**
   * Execute one or more GEL match patterns against the KG and return
   * the entities that bind to the given matchVar.
   */
  executeGEL(
    patterns: string[],
    matchVar: number,
    visibleCollections?: number[],
  ): Promise<EntityRef[]>;
}

// ---------------------------------------------------------------------------
// Gellish relation type UIDs
// ---------------------------------------------------------------------------

/** is a specialization of */
const REL_SPECIALIZATION = 1146;
/** has as discriminating conceptual aspect */
const REL_DISCRIMINATING_ASPECT = 5652;
/** is a qualification of */
const REL_QUALIFICATION_OF = 1726;

// ---------------------------------------------------------------------------
// SemanticQueryService implementation
// ---------------------------------------------------------------------------

/**
 * Merges knowledge-graph and draft-model results into candidate sets
 * with provenance tracking.
 *
 * Plain class — not @Injectable. Instantiated per-session or as a
 * singleton with the KGQueryDelegate injected by the gateway adapter.
 */
export class SemanticQueryServiceImpl implements ISemanticQueryService {
  constructor(
    private readonly kgDelegate: KGQueryDelegate,
    private readonly visibleCollections: number[] = [],
  ) {}

  // -------------------------------------------------------------------------
  // Generic fallback (used by StepContextResolver for `knowledge-graph` sources)
  // -------------------------------------------------------------------------

  async queryCandidates(
    gelQuery: string,
    matchVar: number,
    session: DraftModelSession,
  ): Promise<OptionRef[]> {
    // Query the KG
    const kgResults = shouldQueryKGForPattern(gelQuery)
      ? await this.kgDelegate.executeGEL(
          [gelQuery],
          matchVar,
          this.visibleCollections,
        )
      : [];
    const kgOptions = toOptionRefs(kgResults, 'kg');

    // Overlay draft facts that match the same relation pattern
    const draftOptions = this.draftOverlayFromQuery(
      gelQuery,
      matchVar,
      session,
    );

    return dedupeOptionRefs([...kgOptions, ...draftOptions]);
  }

  // -------------------------------------------------------------------------
  // Purpose-specific: direct supertypes (1146 facts)
  // -------------------------------------------------------------------------

  async directSupertypes(
    subject: EntityRef,
    scope: QueryScope,
  ): Promise<OptionRef[]> {
    const pattern = `${subject.uid} > ${REL_SPECIALIZATION} > ?1`;
    const kgResults = shouldQueryKGForEntity(subject)
      ? await this.kgDelegate.executeGEL(
          [pattern],
          1,
          this.visibleCollections,
        )
      : [];
    const kgOptions = toOptionRefs(kgResults, 'kg');

    // Draft overlay: find 1146 facts where lh_object_uid matches subject
    const draftOptions = this.draftFactsAsOptions(
      scope.draft,
      REL_SPECIALIZATION,
      subject.uid,
      'rh',
    );

    return dedupeOptionRefs([...kgOptions, ...draftOptions]);
  }

  // -------------------------------------------------------------------------
  // Purpose-specific: discriminating conceptual aspects (5652 facts)
  // -------------------------------------------------------------------------

  async discriminatingConceptualAspects(
    subject: EntityRef,
    scope: QueryScope,
  ): Promise<OptionRef[]> {
    const pattern = `${subject.uid} > ${REL_DISCRIMINATING_ASPECT} > ?1`;
    const kgResults = shouldQueryKGForEntity(subject)
      ? await this.kgDelegate.executeGEL(
          [pattern],
          1,
          this.visibleCollections,
        )
      : [];
    const kgOptions = toOptionRefs(kgResults, 'kg');

    // Draft overlay: 5652 facts where lh_object_uid is the subject
    const draftOptions = this.draftFactsAsOptions(
      scope.draft,
      REL_DISCRIMINATING_ASPECT,
      subject.uid,
      'rh',
    );

    return dedupeOptionRefs([...kgOptions, ...draftOptions]);
  }

  // -------------------------------------------------------------------------
  // Purpose-specific: qualifying aspects for supertype axes (multi-hop)
  // -------------------------------------------------------------------------

  async qualifyingAspectsForSupertypeAxes(
    subject: EntityRef,
    scope: QueryScope,
  ): Promise<OptionRef[]> {
    // Hop 1: subject → 1146 → supertypes
    const supertypes = await this.directSupertypes(subject, scope);

    // Hop 2: for each supertype → 5652 → discriminating conceptual aspects
    const allConceptualAspects: OptionRef[] = [];
    for (const supertype of supertypes) {
      const aspects = await this.discriminatingConceptualAspects(
        supertype,
        scope,
      );
      // Tag derivedFrom so the UI knows which axis each aspect belongs to
      for (const aspect of aspects) {
        allConceptualAspects.push({
          ...aspect,
          derivedFrom: [...(aspect.derivedFrom ?? []), supertype],
        });
      }
    }

    // Hop 3: for each conceptual aspect → 1726 → qualifying qualitative aspects
    const results: OptionRef[] = [];
    for (const conceptualAspect of allConceptualAspects) {
      const pattern = `?1 > ${REL_QUALIFICATION_OF} > ${conceptualAspect.uid}`;
      const kgResults = shouldQueryKGForEntity(conceptualAspect)
        ? await this.kgDelegate.executeGEL(
            [pattern],
            1,
            this.visibleCollections,
          )
        : [];
      const kgOptions = toOptionRefs(kgResults, 'kg').map((opt) => ({
        ...opt,
        derivedFrom: [
          ...(opt.derivedFrom ?? []),
          conceptualAspect,
        ],
      }));

      // Draft overlay: 1726 facts where rh_object_uid is the conceptual aspect
      const draftOptions = this.draftFactsAsOptions(
        scope.draft,
        REL_QUALIFICATION_OF,
        conceptualAspect.uid,
        'lh',
      ).map((opt) => ({
        ...opt,
        derivedFrom: [
          ...(opt.derivedFrom ?? []),
          conceptualAspect,
        ],
      }));

      results.push(...kgOptions, ...draftOptions);
    }

    return dedupeOptionRefs(results);
  }

  // -------------------------------------------------------------------------
  // Purpose-specific: candidate conceptual aspects for new qualification
  // -------------------------------------------------------------------------

  async candidateConceptualAspectsForNewQualification(
    frame: ProcedureFrame,
    scope: QueryScope,
  ): Promise<OptionRef[]> {
    const parentSubject = frame.invocation?.parentSubject;
    if (!parentSubject) {
      return [];
    }

    // Find parent subject's supertypes, then their discriminating conceptual aspects
    const supertypes = await this.directSupertypes(parentSubject, scope);

    const results: OptionRef[] = [];
    for (const supertype of supertypes) {
      const aspects = await this.discriminatingConceptualAspects(
        supertype,
        scope,
      );
      for (const aspect of aspects) {
        results.push({
          ...aspect,
          derivedFrom: [...(aspect.derivedFrom ?? []), supertype],
        });
      }
    }

    return dedupeOptionRefs(results);
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  /**
   * Extract draft entities from draft facts matching a given relation type.
   *
   * @param session - the draft model session
   * @param relTypeUid - the relation type UID to match
   * @param anchorUid - the UID on one side of the relation
   * @param returnSide - which side of the fact to return as the candidate:
   *   'rh' returns rh_object (e.g. supertype from a 1146 fact)
   *   'lh' returns lh_object (e.g. qualifier from a 1726 fact)
   */
  private draftFactsAsOptions(
    session: DraftModelSession,
    relTypeUid: number,
    anchorUid: number,
    returnSide: 'lh' | 'rh',
  ): OptionRef[] {
    const results: OptionRef[] = [];
    for (const fact of session.draftFacts) {
      if (fact.rel_type_uid !== relTypeUid) continue;

      if (returnSide === 'rh' && fact.lh_object_uid === anchorUid) {
        results.push({
          uid: fact.rh_object_uid,
          name: fact.rh_object_name,
          isDraft: true,
          source: 'draft',
        });
      } else if (returnSide === 'lh' && fact.rh_object_uid === anchorUid) {
        results.push({
          uid: fact.lh_object_uid,
          name: fact.lh_object_name,
          isDraft: true,
          source: 'draft',
        });
      }
    }
    return results;
  }

  /**
   * Parse a simple GEL query to extract draft overlay candidates.
   * Handles patterns like "?1 > 1146 > ?2" or "730044 > 5652 > ?1".
   */
  private draftOverlayFromQuery(
    gelQuery: string,
    _matchVar: number,
    session: DraftModelSession,
  ): OptionRef[] {
    // Multi-line GEL queries are multi-hop joins — too complex for simple
    // draft overlay parsing. Return empty; purpose-specific methods
    // (e.g. qualifyingAspectsForSupertypeAxes) handle draft merging for those.
    if (gelQuery.includes('\n')) return [];

    // Parse pattern: "{lh} > {rel} > {rh}" or similar
    const parts = gelQuery.split('>').map((s) => s.trim());
    if (parts.length < 3) return [];

    const relStr = parts[1];
    const relTypeUid = parseInt(relStr, 10);
    if (isNaN(relTypeUid)) return [];

    // Determine which side is anchored and which is the variable
    const lhStr = parts[0];
    const rhStr = parts[2];
    const lhIsVar = lhStr.startsWith('?');
    const rhIsVar = rhStr.startsWith('?');

    if (!lhIsVar && rhIsVar) {
      // Anchored on left, variable on right: "730044 > 1146 > ?2"
      const anchorUid = parseInt(lhStr, 10);
      if (isNaN(anchorUid)) return [];
      return this.draftFactsAsOptions(session, relTypeUid, anchorUid, 'rh');
    } else if (lhIsVar && !rhIsVar) {
      // Anchored on right, variable on left: "?1 > 1726 > 730044"
      const anchorUid = parseInt(rhStr, 10);
      if (isNaN(anchorUid)) return [];
      return this.draftFactsAsOptions(session, relTypeUid, anchorUid, 'lh');
    }

    // Both variables or both anchored — can't extract meaningful draft overlay
    return [];
  }
}

// ---------------------------------------------------------------------------
// Utility
// ---------------------------------------------------------------------------

function toOptionRefs(
  entities: EntityRef[],
  source: 'kg' | 'draft',
): OptionRef[] {
  return entities.map((e) => ({ ...e, source }));
}

function shouldQueryKGForEntity(entity: EntityRef): boolean {
  return !entity.isDraft && entity.uid >= 0;
}

function shouldQueryKGForPattern(gelQuery: string): boolean {
  if (gelQuery.includes('\n')) {
    return true;
  }

  const parts = gelQuery.split('>').map((s) => s.trim());
  if (parts.length < 3) {
    return true;
  }

  const [lh, , rh] = parts;
  return !isNegativeAnchoredUid(lh) && !isNegativeAnchoredUid(rh);
}

function isNegativeAnchoredUid(part: string): boolean {
  if (part.startsWith('?')) {
    return false;
  }

  const parsed = parseInt(part, 10);
  return !Number.isNaN(parsed) && parsed < 0;
}

function dedupeOptionRefs(options: OptionRef[]): OptionRef[] {
  const seen = new Set<string>();
  const deduped: OptionRef[] = [];

  for (const option of options) {
    const key = `${option.source}:${option.uid}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    deduped.push(option);
  }

  return deduped;
}
