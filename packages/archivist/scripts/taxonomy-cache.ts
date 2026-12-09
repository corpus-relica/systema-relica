/**
 * Taxonomy cache administration from the box Archivist runs on (#1047).
 *
 *   yarn workspace @relica/archivist taxonomy:reconcile <uid> [uid…]
 *     After a surgical psql change to 1146/1726 facts: bring the lineage and
 *     subtypes caches in line for the lh entities the patch touched (and
 *     everything below them).
 *   yarn workspace @relica/archivist taxonomy:rebuild
 *     Full build: bootstrap after a seed or snapshot restore, and one-time
 *     cleanup. Starts the job and polls it; exits 1 if it fails.
 *   yarn workspace @relica/archivist taxonomy:status
 *
 * Talks to the running Archivist (ARCHIVIST_URL, default
 * http://localhost:3000); Archivist does the work with its own connections.
 */
import { io, Socket } from "socket.io-client";
import { randomUUID } from "crypto";
import { isUid } from "@relica/types";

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

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const socket = io(url, { transports: ["websocket"] });
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", () => resolve());
    socket.once("connect_error", reject);
  });

  try {
    if (command === "reconcile") {
      // UIDs are text as typed ("730000"); anything else is refused
      const uids = args;
      if (uids.length === 0 || uids.some((u) => !isUid(u))) {
        throw new Error("usage: taxonomy:reconcile <uid> [uid…]");
      }
      const summary: any = await request(socket, "taxonomy:reconcile", {
        uids,
      });
      console.log(JSON.stringify(summary, null, 2));
      if (summary.failed?.length) process.exitCode = 1;
    } else if (command === "rebuild") {
      let status: any = await request(socket, "taxonomy:rebuild-start", {});
      while (status.status === "running") {
        console.log(
          `${status.phase} ${status.progress}% (${status.processed}/${status.total} entities)`,
        );
        await sleep(2000);
        status = await request(socket, "taxonomy:rebuild-status", {});
      }
      console.log(JSON.stringify(status, null, 2));
      if (status.status !== "complete") process.exitCode = 1;
    } else if (command === "status") {
      console.log(
        JSON.stringify(
          await request(socket, "taxonomy:rebuild-status", {}),
          null,
          2,
        ),
      );
    } else {
      throw new Error(
        "usage: taxonomy-cache.ts reconcile <uid…> | rebuild | status",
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
