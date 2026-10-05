/**
 * Live check of Archivist → NOUS embeddings (#962), through the same
 * EmbeddingClient Archivist uses.
 *
 *   yarn workspace @relica/archivist embed:probe
 *     Embeds a few texts and prints the model id, dimensions, norms and
 *     cosines ("passenger" should sit nearer "car" than "volcano" does).
 *   yarn workspace @relica/archivist embed:probe --watch 5
 *     Asks every 5 s until interrupted; stop and start NOUS meanwhile to see
 *     `unavailable` at once, the 30 s cooldown, and the probe that recovers.
 *
 * Reaches NOUS at NOUS_HOST/NOUS_PORT (default localhost:3006). Needs no
 * database: it boots only the embedding module.
 */
import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { NOUSSocketClient } from "@relica/websocket-clients";
import { EmbeddingModule } from "../src/embedding/embedding.module";
import {
  EmbeddingClient,
  isEmbedFailure,
} from "../src/embedding/embedding-client.service";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ["../../.env", "../../.env.local"],
    }),
    EmbeddingModule,
  ],
})
class ProbeModule {}

const TEXTS = [
  "car: is a vehicle intended to transport passengers",
  "passenger",
  "volcano",
];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const dot = (a: number[], b: number[]) =>
  a.reduce((s, x, i) => s + x * b[i], 0);
const norm = (v: number[]) => Math.sqrt(dot(v, v));

async function once(client: EmbeddingClient): Promise<boolean> {
  const started = Date.now();
  const result = await client.embed(TEXTS, "document");
  const ms = Date.now() - started;
  if (isEmbedFailure(result)) {
    console.log(
      `${new Date().toISOString()}  ${result.reason}: ${result.message} (${ms} ms)`,
    );
    return false;
  }
  const [car, passenger, volcano] = result.vectors;
  console.log(
    `${new Date().toISOString()}  ok ${result.model}, ${result.dimensions} dims, ` +
      `${result.vectors.length} vectors in ${ms} ms`,
  );
  console.log(`  lengths: ${result.vectors.map((v) => v.length).join(", ")}`);
  console.log(
    `  norms:   ${result.vectors.map((v) => norm(v).toFixed(6)).join(", ")}`,
  );
  console.log(
    `  cosine(car, passenger) ${dot(car, passenger).toFixed(4)}  ` +
      `cosine(car, volcano) ${dot(car, volcano).toFixed(4)}`,
  );
  console.log(`  truncated: [${result.truncated.join(", ")}]`);
  return true;
}

async function main() {
  const watchIndex = process.argv.indexOf("--watch");
  const every =
    watchIndex >= 0 ? Number(process.argv[watchIndex + 1] || 5) * 1000 : 0;

  const app = await NestFactory.createApplicationContext(ProbeModule, {
    logger: ["error", "warn", "log"],
  });
  const nous = app.get(NOUSSocketClient);
  const client = app.get(EmbeddingClient);

  // The socket connects in the background on module init; give it a moment.
  for (let i = 0; i < 20 && !nous.isConnected(); i++) await sleep(250);

  let ok = await once(client);
  while (every) {
    await sleep(every);
    ok = await once(client);
  }
  await app.close();
  process.exit(ok ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
