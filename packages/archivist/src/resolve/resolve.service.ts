import { Injectable } from "@nestjs/common";
import {
  resolveHiddenThingMessage,
  type NOUSJudgement,
  type ResolveAnswer,
  type ResolveInput,
  type ResolveJudgeInfo,
  type ResolveMention,
  type ResolveRelated,
  type ResolveResult,
} from "@relica/websocket-contracts";
import { CacheService } from "../cache/cache.service";
import { FactService } from "../fact/fact.service";
import { GellishBaseService } from "../gellish-base/gellish-base.service";
import { SearchService } from "../search/search.service";
import type { Candidate } from "./candidate-pool";
import { findCandidates, kindsOf } from "./candidate-nets";
import { evidenceCard } from "./evidence-card";
import { isJudgeFailure, JudgeClient } from "./judge-client.service";
import {
  limited,
  memoised,
  READ_CONCURRENCY,
  uidOf,
  type FactRow,
  type Metadata,
  type ResolveReads,
} from "./reads";
import { fitsEnds, readingOf } from "./relation-reading";
import { Uid } from "@relica/types";

const ANYTHING = "730000";

/**
 * search:resolve (#1309): which existing thing each mention means.
 *
 * Archivist finds the candidates and writes their evidence cards, all under
 * the caller's collections; NOUS's judge picks, with its own cut-off and
 * verdict rules (ADR-026 "Scope Clarification": the judge reads no graph).
 * Without a judge every verdict is `ambiguous`, never `probably-new`.
 * Designed in the resolve lab (ctx `resolve-eval/DECISIONS.md`).
 */
@Injectable()
export class ResolveService {
  constructor(
    private readonly searchService: SearchService,
    private readonly factService: FactService,
    private readonly gellishBaseService: GellishBaseService,
    private readonly cacheService: CacheService,
    private readonly judgeClient: JudgeClient,
  ) {}

  async resolve(
    input: ResolveInput,
    visibleCollections: Uid[],
  ): Promise<ResolveResult> {
    const mentions = input.mentions;
    if (!visibleCollections?.length) {
      return {
        answers: mentions.map((m) => ({
          mention: m.mention,
          verdict: "ambiguous",
          candidates: [],
          retrieval: { vectors: "skipped" },
        })),
        judge: {
          model: null,
          cutoff: null,
          calibrated: false,
          available: false,
          reason: "No collections to read",
        },
      };
    }
    const reads = memoised(
      limited(this.readsFor(visibleCollections), READ_CONCURRENCY),
    );
    await this.refuseHidden(reads, mentions);

    const kinds = await kindsOf(reads);
    const found = await findCandidates(reads, mentions);
    const judged = await Promise.all(
      found.map(async ({ mention, pool, candidates }) => {
        const kept =
          mention.want === "relation" && mention.context?.ends
            ? await this.fittingEnds(reads, mention, candidates)
            : candidates;
        const cards = await Promise.all(
          kept.map((c) => evidenceCard(reads, kinds, c, mention)),
        );
        return {
          mention,
          retrieval: pool.retrieval(),
          candidates: kept,
          cards,
        };
      }),
    );

    const verdicts = await this.judgeClient.judge(
      judged.map(({ mention, retrieval, cards }) => ({
        mention,
        candidates: cards,
        retrieval,
      })),
    );
    const judge: ResolveJudgeInfo = isJudgeFailure(verdicts)
      ? {
          model: null,
          cutoff: null,
          calibrated: false,
          available: false,
          reason: verdicts.message,
        }
      : {
          model: verdicts.model,
          cutoff: verdicts.cutoff,
          calibrated: verdicts.calibrated,
          available: true,
        };

    const answers = await Promise.all(
      judged.map(async ({ mention, retrieval, candidates, cards }, i) => {
        const judgement: NOUSJudgement | undefined = isJudgeFailure(verdicts)
          ? undefined
          : verdicts.judgements[i];
        const p = new Map(
          (judgement?.probabilities ?? []).flatMap((x) =>
            x.uid === null ? [] : [[x.uid, x.probability] as const],
          ),
        );
        const newThing = judgement?.probabilities.find((x) => x.uid === null);
        const answer: ResolveAnswer = {
          mention: mention.mention,
          verdict: judgement?.verdict ?? "ambiguous",
          ...(newThing ? { newProbability: newThing.probability } : {}),
          candidates: candidates.map((c, j) => ({
            uid: c.uid,
            name: c.hit.name,
            ...(p.has(c.uid) ? { probability: p.get(c.uid) } : {}),
            card: cards[j],
          })),
          retrieval,
        };
        // The judge's rule, kept here too: no "new" without meaning search.
        if (
          answer.verdict === "probably-new" &&
          retrieval.vectors === "unavailable"
        )
          answer.verdict = "ambiguous";
        // A judge may only pick from the list it was given.
        if (
          answer.verdict === "matched" &&
          !candidates.some((c) => c.uid === judgement?.uid)
        )
          answer.verdict = "ambiguous";
        if (
          answer.verdict !== "ambiguous" &&
          judgement?.probability !== undefined
        )
          answer.probability = judgement.probability;
        if (answer.verdict === "matched") {
          answer.uid = judgement!.uid;
          if (mention.want === "relation") {
            const picked = candidates.find((c) => c.uid === answer.uid)!;
            const reading = await readingOf(
              reads,
              picked.uid,
              picked.hit.name,
              mention.mention,
            );
            if (reading) answer.reading = reading;
          }
        }
        return answer;
      }),
    );
    return { answers, judge };
  }

  /** `under` and the context's UIDs must be things the caller can see (#1217): refused, never answered empty. */
  private async refuseHidden(reads: ResolveReads, mentions: ResolveMention[]) {
    const uids = new Set<Uid>();
    for (const m of mentions) {
      if (m.under && m.under !== ANYTHING) uids.add(m.under);
      const refs: ResolveRelated[] = [
        ...(m.context?.related ?? []),
        ...((m.context?.ends as ResolveRelated[] | undefined) ?? []),
      ];
      for (const r of refs) if (r.uid) uids.add(r.uid);
    }
    if (!uids.size) return;
    const seen = await reads.metadata([...uids]);
    const hidden = [...uids].find((u) => !seen.has(u));
    if (hidden !== undefined)
      throw new Error(resolveHiddenThingMessage(hidden));
  }

  private async fittingEnds(
    reads: ResolveReads,
    mention: ResolveMention,
    candidates: Candidate[],
  ) {
    const fits = await Promise.all(
      candidates.map((c) => fitsEnds(reads, c.uid, mention.context?.ends)),
    );
    return candidates.filter((_, i) => fits[i]);
  }

  private readsFor(visibleCollections: Uid[]): ResolveReads {
    const facts = (uid: Uid) =>
      this.factService.getAllRelatedFacts(uid, visibleCollections);
    return {
      search: (input) =>
        this.searchService.searchHybrid(input, visibleCollections),
      factsOf: facts,
      metadata: async (uids) => {
        const { entities } = await this.gellishBaseService.getEntitiesMetadata(
          uids,
          visibleCollections,
        );
        return new Map(
          entities.map((e) => [
            e.uid,
            { nature: e.nature, category: e.category } as Metadata,
          ]),
        );
      },
      coneOf: async (uid) =>
        new Set([
          uid,
          ...(await this.cacheService.allDescendantsOf(uid)).map(Number),
        ]),
      kindChain: async (uid, steps) => {
        const { facts: rows } =
          await this.gellishBaseService.getSpecializationHierarchy(
            uid,
            visibleCollections,
          );
        const up = new Map<Uid, Array<[number, string]>>();
        for (const f of rows ?? []) {
          const list = up.get(uidOf(f.lh_object_uid)) ?? [];
          list.push([uidOf(f.rh_object_uid), f.rh_object_name]);
          up.set(uidOf(f.lh_object_uid), list);
        }
        const chain: string[][] = [];
        let level = [uid];
        for (let i = 0; i < steps; i++) {
          const next = level.flatMap((u) => up.get(u) ?? []);
          if (!next.length) break;
          chain.push([...new Set(next.map(([, n]) => n))]);
          level = [...new Set(next.map(([u]) => u))];
        }
        return chain;
      },
      subtypeNames: async (uid) => {
        const rows = await this.factService.getSubtypes(
          uid,
          visibleCollections,
        );
        return [
          ...new Set(
            rows
              .filter((f: FactRow) => uidOf(f.rh_object_uid) === uid)
              .map((f: FactRow) => f.lh_object_name as string),
          ),
        ].sort();
      },
      requiredRoles: async (uid) => {
        const { role1, role2 } =
          await this.gellishBaseService.getRequiredRoles(uid);
        const role = (r: { uid: Uid; name: string } | null) =>
          r ? { uid: r.uid, name: r.name } : null;
        return { role1: role(role1), role2: role(role2) };
      },
      canPlay: async (thing, roleUid) => {
        const players = new Set(
          (
            await this.gellishBaseService.getPossibleRolePlayers(
              roleUid,
              visibleCollections,
            )
          ).map((f: FactRow) => uidOf(f.lh_object_uid)),
        );
        if (players.has(ANYTHING)) return true;
        const meta = (
          await this.gellishBaseService.getEntitiesMetadata(
            [thing],
            visibleCollections,
          )
        ).entities[0];
        const kinds =
          meta?.nature === "kind"
            ? [thing]
            : (await facts(thing))
                .filter(
                  (f) =>
                    uidOf(f.lh_object_uid) === thing &&
                    [1225, 1726].includes(uidOf(f.rel_type_uid)),
                )
                .map((f) => uidOf(f.rh_object_uid));
        for (const kind of kinds) {
          const lineage = [
            kind,
            ...(await this.cacheService.lineageOf(kind)).map(Number),
          ];
          if (lineage.some((k) => players.has(k))) return true;
        }
        return false;
      },
    };
  }
}
