import e2eGlobalSetup from '../e2e/global-setup';
import { readMarker } from '../e2e/template';

/**
 * Content checks (#1056) run on the E2E clone machinery, so they share its
 * run lock: never run them alongside `test:e2e`. What they check is the dev
 * graph as of the template dump, so the run starts by saying when that was.
 */
export default async function globalSetup(): Promise<void> {
  await e2eGlobalSetup();
  const marker = await readMarker();
  console.log(
    `[content-check] checking ${marker?.source ?? '?'} as of ${marker?.builtAt ?? '?'} (${marker?.facts ?? '?'} facts)`,
  );
}
