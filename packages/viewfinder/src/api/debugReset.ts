import type { AxiosInstance } from "axios";

export const DEBUG_RESET_PATH = "/api/prism/debug/reset-system";
export const DEBUG_SECRET_HEADER = "x-debug-secret";

export interface DebugResetResult {
  success: boolean;
  error?: string;
  errors?: string[];
}

export async function postDebugReset(
  http: Pick<AxiosInstance, "post">,
  secret: string,
): Promise<DebugResetResult> {
  const response = await http.post<DebugResetResult>(
    DEBUG_RESET_PATH,
    {},
    secret ? { headers: { [DEBUG_SECRET_HEADER]: secret } } : undefined,
  );
  return response.data;
}
