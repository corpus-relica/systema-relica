import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  PrismActions,
  StatsActions,
  type StatsSnapshot,
  type StatsSweepName,
  type StatsSweepResult,
} from "@relica/websocket-contracts";
import { portalWs } from "../../socket";
import {
  isRebuilding,
  POLL_MS,
  REBUILD_POLL_MS,
  STATS_REQUEST,
} from "./format";

export const STATS_QUERY_KEY = ["dashboard-stats"];

/**
 * The dashboard's numbers (#1043), asked while the page is mounted and
 * every POLL_MS after; react-query stops polling when the page unmounts, so
 * a closed dashboard asks nothing. Waits for Portal's auth first (a reload's
 * first request otherwise goes out before it, and is refused).
 */
export function useDashboardStats() {
  return useQuery({
    queryKey: STATS_QUERY_KEY,
    queryFn: async (): Promise<StatsSnapshot> => {
      await portalWs.whenAuthenticated();
      return portalWs.sendRequest(StatsActions.GET, STATS_REQUEST);
    },
    // Faster while a rebuild runs, so its progress shows as it goes.
    refetchInterval: (query) =>
      isRebuilding(query.state.data?.rebuild) ? REBUILD_POLL_MS : POLL_MS,
    refetchIntervalInBackground: false,
    retry: 1,
  });
}

/** Runs a sweep (admins), then refreshes the page's numbers. */
export function useRunSweep() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (name: StatsSweepName): Promise<StatsSweepResult> => {
      await portalWs.whenAuthenticated();
      return portalWs.sendRequest(StatsActions.RUN_SWEEP, { name });
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: STATS_QUERY_KEY }),
  });
}

/** Starts a taxonomy cache rebuild (admins), as Settings does. */
export function useRebuildCache() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      await portalWs.whenAuthenticated();
      return portalWs.sendRequest(PrismActions.REBUILD_CACHE, {});
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: STATS_QUERY_KEY }),
  });
}
