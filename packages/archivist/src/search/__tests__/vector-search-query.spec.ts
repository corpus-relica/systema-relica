import {
  hybridSearchQuery,
  VECTOR_SEARCH_SETTINGS,
  vectorSearchQuery,
} from "../../graph/queries.pg";
import { isDateUidSql } from "@relica/types";

// #965: the meaning half of search:hybrid. Hidden things must never take a
// place among the nearest neighbours, so every rule sits inside the scan.
describe("vectorSearchQuery (#965)", () => {
  const [near, rest] = vectorSearchQuery.split("LIMIT $3");

  it("applies the scope and every thing rule before the limit", () => {
    expect(rest).toBeDefined();
    expect(near).toContain("e.model_id = $2");
    expect(near).toContain("d.collection_uid = ANY($4::text[])");
    expect(near).toContain(
      "($11::text[] IS NULL OR d.collection_uid = ANY($11::text[]))",
    );
    expect(near).toContain("e.uid = ANY($5::text[])");
    for (const param of ["$6", "$7", "$8", "$9", "$10"]) {
      expect(near).toContain(param);
    }
    expect(near).toContain("ORDER BY e.embedding <=> $1::vector");
  });

  it("cuts by an absolute similarity after the scan, never relative to the best hit", () => {
    expect(rest).toContain("n.similarity >= $12");
    expect(vectorSearchQuery).not.toMatch(/max\(|first_value|over\s*\(/i);
  });

  it("names a thing only from a defining fact in the caller's collections", () => {
    expect(rest).toContain("o.rel_type_uid IN ('1146', '1225', '1726')");
    expect(rest).toContain("o.collection_uid = ANY($4::text[])");
  });

  it("shares the thing rules with the name search", () => {
    // A date's UID is the date itself: never matched (isDateUid's SQL twin).
    for (const rule of [
      `NOT ${isDateUidSql("b.uid")}`,
      "WHEN $9::text[] IS NULL THEN NOT", // name search: valuesOf is $9
    ]) {
      expect(hybridSearchQuery).toContain(rule);
    }
    expect(vectorSearchQuery).toContain(`NOT ${isDateUidSql("e.uid")}`);
    expect(vectorSearchQuery).toContain("WHEN $8::text[] IS NULL THEN NOT");
  });

  it("keeps scanning when filters drop candidates", () => {
    expect(VECTOR_SEARCH_SETTINGS).toEqual({
      "hnsw.ef_search": "100",
      "hnsw.iterative_scan": "relaxed_order",
      "hnsw.max_scan_tuples": "50000",
    });
  });
});
