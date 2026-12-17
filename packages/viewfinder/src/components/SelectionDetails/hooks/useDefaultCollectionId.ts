import type { Uid } from "@relica/types";
import { useQuery } from "@tanstack/react-query";
import { getUserSettings } from "../../../utils/defaultCollectionUtils";

/**
 * The caller's saved default collection (user settings), or null. Used to
 * mirror Archivist's write rules in the UI, e.g. who sees the rename pencil
 * (#1074); Archivist still decides.
 */
export const useDefaultCollectionId = (): Uid | null => {
  const { data } = useQuery({
    queryKey: ["userSettings", "defaultCollectionId"],
    queryFn: async () => (await getUserSettings()).defaultCollectionId,
    staleTime: 60_000,
  });
  return data ?? null;
};

/**
 * The collections the caller owns, their default included (#1288), from user
 * settings. Like the default, it only mirrors Archivist's write rules in the
 * UI; Archivist still decides.
 */
export const useOwnedCollectionIds = (): Uid[] => {
  const { data } = useQuery({
    queryKey: ["userSettings", "ownedCollectionIds"],
    queryFn: async () => (await getUserSettings()).ownedCollectionIds ?? [],
    staleTime: 60_000,
  });
  return data ?? [];
};
