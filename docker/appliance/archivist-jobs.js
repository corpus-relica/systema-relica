/**
 * Archivist's maintenance jobs, on the appliance (#1409).
 *
 * The same requests as packages/archivist/scripts/taxonomy-cache.ts and
 * embeddings.ts, which the appliance can't run: they are TypeScript, run by
 * ts-node, and the release artifact ships neither. appliance.sh pipes this
 * file into `node -` inside the app container, where socket.io-client is
 * installed and Archivist answers on localhost:3000.
 *
 *   taxonomy reconcile <uid…> | taxonomy rebuild | taxonomy status
 *   embeddings backfill [--collection <uid> | --uids <uid,uid…>] [--force]
 *   embeddings status
 *
 * Long jobs are started, then polled until they end; exits 1 unless they
 * complete. If a request times out, ask for the status rather than starting
 * again: the job may still be running.
 */
const { io } = require("socket.io-client");
const { randomUUID } = require("crypto");

const url = process.env.ARCHIVIST_URL || "http://localhost:3000";
const usage =
  "usage: taxonomy reconcile <uid…> | taxonomy rebuild | taxonomy status\n" +
  "       embeddings backfill [--collection <uid> | --uids <uid,uid…>] [--force] | embeddings status";

function request(socket, action, payload) {
  const message = { id: randomUUID(), type: "request", service: "archivist", action, payload };
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${action}: no answer after 60s`)), 60_000);
    socket.emit(action, message, (response) => {
      clearTimeout(timer);
      if (response && response.success === false) {
        reject(new Error(response.error?.message ?? JSON.stringify(response.error)));
      } else {
        resolve(response?.data ?? response);
      }
    });
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function positiveInts(values) {
  const uids = values.map(Number);
  if (uids.length === 0 || uids.some((u) => !Number.isSafeInteger(u) || u <= 0)) {
    throw new Error(usage);
  }
  return uids;
}

function backfillPayload(args) {
  const payload = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--force") payload.force = true;
    else if (args[i] === "--collection") payload.collectionUid = positiveInts([args[++i]])[0];
    else if (args[i] === "--uids") payload.uids = positiveInts((args[++i] ?? "").split(",").filter(Boolean));
    else throw new Error(usage);
  }
  return payload;
}

async function poll(socket, statusAction, first, describe) {
  let status = first;
  while (status.status === "running" || status.status === "waiting") {
    console.log(describe(status));
    await sleep(2000);
    status = await request(socket, statusAction, {});
  }
  console.log(JSON.stringify(status, null, 2));
  if (status.status !== "complete") process.exitCode = 1;
}

const taxonomyLine = (s) => `${s.phase} ${s.progress}% (${s.processed}/${s.total} entities)`;
const embeddingsLine = (s) =>
  `${s.status}${s.phase ? ` ${s.phase}` : ""} ${s.progress}% ` +
  `(${s.done}/${s.total}: ${s.embedded} embedded, ${s.skipped} unchanged` +
  `${s.failed ? `, ${s.failed} refused` : ""})` +
  `${s.status === "waiting" ? ` waiting for NOUS since ${s.waitingSince}: ${s.error}` : ""}`;

async function run(socket, [area, command, ...args]) {
  const show = async (action, payload = {}) =>
    console.log(JSON.stringify(await request(socket, action, payload), null, 2));

  if (area === "taxonomy" && command === "reconcile") {
    const summary = await request(socket, "taxonomy:reconcile", { uids: positiveInts(args) });
    console.log(JSON.stringify(summary, null, 2));
    if (summary.failed?.length) process.exitCode = 1;
  } else if (area === "taxonomy" && command === "rebuild") {
    await poll(socket, "taxonomy:rebuild-status", await request(socket, "taxonomy:rebuild-start", {}), taxonomyLine);
  } else if (area === "taxonomy" && command === "status") {
    await show("taxonomy:rebuild-status");
  } else if (area === "embeddings" && command === "backfill") {
    const start = await request(socket, "embeddings:backfill-start", backfillPayload(args));
    await poll(socket, "embeddings:backfill-status", start, embeddingsLine);
  } else if (area === "embeddings" && command === "status") {
    await show("embeddings:backfill-status");
  } else {
    throw new Error(usage);
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (!["taxonomy", "embeddings"].includes(args[0])) throw new Error(usage);
  const socket = io(url, { transports: ["websocket"] });
  await new Promise((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("connect_error", reject);
  });
  try {
    await run(socket, args);
  } finally {
    socket.close();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
