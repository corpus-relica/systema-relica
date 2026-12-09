/**
 * Benson's private entities for the search eval set's `own` bucket (#960):
 * a few kinds and individuals in his collection, so the set can check that
 * a user's own private things rank well for him.
 *
 *   yarn workspace @relica/archivist search:eval:fixtures
 *
 * Writes once, on dev, through Portal as benson (`POST /fact/submit-batch`;
 * Archivist lets him write only to his own collection, #1102). Run again,
 * it finds them and writes nothing. If only some exist, it stops and says
 * which, rather than guess.
 */
import { Pool } from "pg";
import { Fetch } from "../adapters/adapter";
import { BENSON, bensonToken } from "../adapters/auth";
import { pgLookup } from "../resolve";
import { Uid } from "@relica/types";

const VEHICLE = "670122";
const CAR = "670024";

/** name, the kind's name, and the facts that make it (temp UIDs 1–4). */
export const ENTITIES = [
  { name: "bicycle", kind: "vehicle" },
  { name: "cargo bike", kind: "bicycle" },
  { name: "Benson's cargo bike", kind: "cargo bike" },
  { name: "Benson's car", kind: "car" },
];

const kindFact = (
  uid: Uid,
  name: string,
  parentUid: Uid,
  parentName: string,
  clause: string,
) => ({
  lh_object_uid: uid,
  lh_object_name: name,
  rel_type_uid: "1146",
  rel_type_name: "is a specialization of",
  rh_object_uid: parentUid,
  rh_object_name: parentName,
  partial_definition: clause,
  full_definition: `is a ${parentName} ${clause}`,
});

const individualFact = (
  uid: Uid,
  name: string,
  kindUid: Uid,
  kindName: string,
  description: string,
) => ({
  lh_object_uid: uid,
  lh_object_name: name,
  rel_type_uid: "1225",
  rel_type_name: "is classified as a",
  rh_object_uid: kindUid,
  rh_object_name: kindName,
  partial_definition: description,
  full_definition: description,
});

export const FACTS = [
  kindFact(
    "1",
    "bicycle",
    VEHICLE,
    "vehicle",
    "that has two wheels and pedals",
  ),
  {
    lh_object_uid: "1",
    lh_object_name: "push bike",
    rel_type_uid: "1981",
    rel_type_name: "is a synonym of",
    rh_object_uid: "1",
    rh_object_name: "bicycle",
  },
  kindFact(
    "2",
    "cargo bike",
    "1",
    "bicycle",
    "that has a platform or box for loads",
  ),
  individualFact(
    "3",
    "Benson's cargo bike",
    "2",
    "cargo bike",
    "the test account's cargo bike",
  ),
  individualFact("4", "Benson's car", CAR, "car", "the test account's car"),
];

async function main(): Promise<number> {
  const pool = new Pool({
    host: process.env.POSTGRES_HOST || "localhost",
    port: Number(process.env.POSTGRES_PORT || 5432),
    database: process.env.POSTGRES_DB || "postgres",
    user: process.env.POSTGRES_USER || "postgres",
    password: process.env.POSTGRES_PASSWORD || "password",
    max: 1,
  });
  try {
    const lookup = pgLookup(pool);
    const found = await Promise.all(
      ENTITIES.map(async (e) => ({
        ...e,
        uids: await lookup.findRelica(e.name, e.kind),
      })),
    );
    const present = found.filter((e) => e.uids.length);
    if (present.length === ENTITIES.length) {
      for (const e of found)
        console.log(`exists  ${e.name} (${e.kind}): ${e.uids.join(", ")}`);
      return 0;
    }
    if (present.length) {
      for (const e of present)
        console.log(`exists  ${e.name} (${e.kind}): ${e.uids.join(", ")}`);
      console.error(
        "only some exist: remove them from benson's collection, or finish by hand",
      );
      return 1;
    }

    const fetchFn = fetch as unknown as Fetch;
    const token = await bensonToken(fetchFn);
    const portal = process.env.PORTAL_URL || "http://localhost:2204";
    const response = await fetchFn(`${portal}/fact/submit-batch`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ facts: FACTS }),
    });
    const body = (await response.json()) as {
      success?: boolean;
      message?: string;
      error?: string;
      validationErrors?: unknown[];
      facts?: {
        fact_uid: Uid;
        lh_object_uid: Uid;
        lh_object_name: string;
        collection_uid: Uid;
      }[];
    };
    // A rejected batch is data, not an error (PROJECT_LORE).
    if (
      !response.ok ||
      body?.success === false ||
      !Array.isArray(body?.facts)
    ) {
      console.error(
        `not written: HTTP ${response.status} ${body?.message ?? body?.error ?? ""} ${JSON.stringify(body?.validationErrors ?? [])}`,
      );
      return 1;
    }
    for (const f of body.facts)
      console.log(
        `written ${f.fact_uid}: ${f.lh_object_uid} ${f.lh_object_name} [${f.collection_uid}]`,
      );
    const wrong = body.facts.filter(
      (f) => Number(f.collection_uid) !== BENSON.defaultCollectionId,
    );
    if (wrong.length) {
      console.error(`${wrong.length} facts landed outside benson's collection`);
      return 1;
    }
    return 0;
  } finally {
    await pool.end();
  }
}

if (require.main === module)
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    },
  );
