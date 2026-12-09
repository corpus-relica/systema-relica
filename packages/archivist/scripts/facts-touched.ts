/**
 * After direct SQL (#951), from the box Archivist runs on:
 *
 *   yarn workspace @relica/archivist facts:touched --facts <uid…> [--entities <uid…>]
 *
 * Names the facts (and, for facts that were deleted or moved off a 1146/1726
 * fact, the entities) a migration or a hand patch changed. Archivist reads
 * the facts again and announces them like its own writes: the taxonomy
 * caches are reconciled, the embeddings refreshed, and the environments
 * holding the facts updated (deleted ones dropped).
 *
 * Talks to the running Archivist (ARCHIVIST_URL, default
 * http://localhost:3000); Archivist does the work with its own connections.
 */
import { io } from "socket.io-client";
import { randomUUID } from "crypto";
import { Uid } from "@relica/types";

const url = process.env.ARCHIVIST_URL || "http://localhost:3000";
const USAGE =
  "usage: facts:touched --facts <uid…> [--entities <uid…>] (at least one UID)";

function parse(args: string[]): { factUids: Uid[]; entityUids: Uid[] } {
  const lists = { factUids: [] as number[], entityUids: [] as number[] };
  let into: number[] | null = null;
  for (const arg of args) {
    if (arg === "--facts") into = lists.factUids;
    else if (arg === "--entities") into = lists.entityUids;
    else {
      const uid = Number(arg);
      if (!into || !Number.isSafeInteger(uid) || uid <= 0)
        throw new Error(USAGE);
      into.push(uid);
    }
  }
  if (lists.factUids.length + lists.entityUids.length === 0) {
    throw new Error(USAGE);
  }
  return lists;
}

async function main() {
  const payload = parse(process.argv.slice(2));
  const socket = io(url, { transports: ["websocket"] });
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", () => resolve());
    socket.once("connect_error", reject);
  });
  try {
    const action = "facts:touched";
    const summary: any = await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`${action}: no answer after 60s`)),
        60_000,
      );
      socket.emit(
        action,
        {
          id: randomUUID(),
          type: "request",
          service: "archivist",
          action,
          payload,
        },
        (response: any) => {
          clearTimeout(timer);
          if (response?.success === false) {
            reject(
              new Error(
                response.error?.message ?? JSON.stringify(response.error),
              ),
            );
          } else {
            resolve(response?.data ?? response);
          }
        },
      );
    });
    console.log(JSON.stringify(summary, null, 2));
    if (summary.taxonomy?.failed?.length) process.exitCode = 1;
  } finally {
    socket.close();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
