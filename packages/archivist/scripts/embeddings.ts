/**
 * Entity embeddings backfill from the box Archivist runs on (#963).
 *
 *   yarn workspace @relica/archivist embeddings:backfill [--force]
 *     Every thing: embeds what changed, removes rows of things that are gone.
 *   yarn workspace @relica/archivist embeddings:backfill --collection <uid> [--force]
 *     The things with a fact in one collection.
 *   yarn workspace @relica/archivist embeddings:backfill --uids <uid,uid…> [--force]
 *     Just these things.
 *   yarn workspace @relica/archivist embeddings:status
 *
 * Starts the job and polls it; exits 1 unless it completes. If the request
 * times out, run embeddings:status rather than starting again: the job may
 * still be running. NOUS must be up with OPENAI_API_KEY; while it isn't, the
 * job waits up to 5 minutes before giving up.
 *
 * Talks to the running Archivist (ARCHIVIST_URL, default
 * http://localhost:3000); Archivist does the work with its own connections.
 */
import { io, Socket } from "socket.io-client";
import { randomUUID } from "crypto";
import { isUid, Uid } from "@relica/types";

const url = process.env.ARCHIVIST_URL || "http://localhost:3000";

function request<T>(
  socket: Socket,
  action: string,
  payload: object,
): Promise<T> {
  const message = {
    id: randomUUID(),
    type: "request",
    service: "archivist",
    action,
    payload,
  };
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${action}: no answer after 60s`)),
      60_000,
    );
    socket.emit(action, message, (response: any) => {
      clearTimeout(timer);
      if (response?.success === false) {
        reject(
          new Error(response.error?.message ?? JSON.stringify(response.error)),
        );
      } else {
        resolve(response?.data ?? response);
      }
    });
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const usage =
  "usage: embeddings.ts backfill [--collection <uid> | --uids <uid,uid…>] [--force] | status";

function backfillPayload(args: string[]) {
  const payload: { uids?: Uid[]; collectionUid?: Uid; force?: boolean } = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--force") payload.force = true;
    else if (arg === "--collection") payload.collectionUid = args[++i];
    else if (arg === "--uids") {
      payload.uids = (args[++i] ?? "").split(",").filter(Boolean);
    } else throw new Error(usage);
  }
  const ids = [
    ...(payload.uids ?? []),
    ...(payload.collectionUid !== undefined ? [payload.collectionUid] : []),
  ];
  // A UID is text as typed ("730000", "#34E-1"); anything else is refused
  if (ids.some((u) => !isUid(u))) {
    throw new Error(usage);
  }
  return payload;
}

const line = (s: any) =>
  `${s.status}${s.phase ? ` ${s.phase}` : ""} ${s.progress}% ` +
  `(${s.done}/${s.total}: ${s.embedded} embedded, ${s.skipped} unchanged` +
  `${s.failed ? `, ${s.failed} refused` : ""})` +
  `${s.status === "waiting" ? ` waiting for NOUS since ${s.waitingSince}: ${s.error}` : ""}`;

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const payload = command === "backfill" ? backfillPayload(args) : null;
  if (command !== "backfill" && command !== "status") throw new Error(usage);

  const socket = io(url, { transports: ["websocket"] });
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", () => resolve());
    socket.once("connect_error", reject);
  });

  try {
    if (payload) {
      let status: any = await request(
        socket,
        "embeddings:backfill-start",
        payload,
      );
      while (status.status === "running" || status.status === "waiting") {
        console.log(line(status));
        await sleep(2000);
        status = await request(socket, "embeddings:backfill-status", {});
      }
      console.log(JSON.stringify(status, null, 2));
      if (status.status !== "complete") process.exitCode = 1;
    } else {
      console.log(
        JSON.stringify(
          await request(socket, "embeddings:backfill-status", {}),
          null,
          2,
        ),
      );
    }
  } finally {
    socket.close();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
