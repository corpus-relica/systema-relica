import { createHash } from 'crypto';
import NodeEnvironment from 'jest-environment-node';
import {
  CLONE_PREFIX,
  RUN_REDIS_DB,
  TEMPLATE_REDIS_DB,
  copyRedisDb,
  createClone,
  dropClone,
  flushRedisDb,
} from './template';

/**
 * Gives every E2E spec file a pristine copy of the template (#1048): its own
 * Postgres clone and a fresh copy of the Redis template in the run index.
 * Both are thrown away after the file, so specs need no cleanup.
 *
 * A test environment rather than setup-file hooks: `teardown()` runs after
 * every hook in the file, including the spec's own `afterAll`.
 */
type EnvironmentArgs = ConstructorParameters<typeof NodeEnvironment>;

export default class CloneEnvironment extends NodeEnvironment {
  private readonly cloneName: string;

  constructor(config: EnvironmentArgs[0], context: EnvironmentArgs[1]) {
    super(config, context);
    const runId = process.env.E2E_RUN_ID;
    if (!runId) {
      throw new Error(
        'E2E_RUN_ID is not set: run E2E specs with `yarn test:e2e` (test/jest-e2e.json).',
      );
    }
    const file = createHash('sha1')
      .update(context.testPath)
      .digest('hex')
      .slice(0, 10);
    this.cloneName = `${CLONE_PREFIX}${runId}_${file}`;
  }

  async setup(): Promise<void> {
    await super.setup();
    await createClone(this.cloneName);
    await copyRedisDb(TEMPLATE_REDIS_DB, RUN_REDIS_DB);
    // The spec file sees its own copy of process.env.
    this.global.process.env.POSTGRES_DB = this.cloneName;
    this.global.process.env.E2E_REDIS_DB = String(RUN_REDIS_DB);
  }

  async teardown(): Promise<void> {
    try {
      await dropClone(this.cloneName);
      await flushRedisDb(RUN_REDIS_DB);
    } finally {
      await super.teardown();
    }
  }
}
