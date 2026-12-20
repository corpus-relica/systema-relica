export const DEFAULT_BIND_HOST = "127.0.0.1";

/**
 * The address a service listens on: `<SERVICE>_BIND_HOST`, else `BIND_HOST`,
 * else loopback (`127.0.0.1`). An empty setting counts as unset.
 */
export function bindHostOf(
  service: string,
  env: Record<string, string | undefined>,
): string {
  return (
    env[`${service.toUpperCase()}_BIND_HOST`] ||
    env.BIND_HOST ||
    DEFAULT_BIND_HOST
  );
}
