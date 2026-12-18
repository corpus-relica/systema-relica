import { getGuestToken } from "../../PortalClient";
import { initializeWebSocket, portalWs } from "../../socket";
import { withRetry } from "../../utils/ErrorHandler";

export const withFreshGuestToken = async <T>(
  call: () => Promise<T>,
): Promise<T> => {
  const { access_token } = await withRetry(() => getGuestToken(), {
    maxRetries: 2,
    baseDelay: 1000,
  });
  localStorage.setItem("access_token", access_token);
  if (portalWs.isConnected()) {
    void portalWs.reauthenticate(access_token).catch(() => undefined);
  } else {
    await initializeWebSocket(access_token);
  }
  return call();
};
