import { useQuery } from "@tanstack/react-query";
import { getUserSettings } from "../../../utils/defaultCollectionUtils";

/**
 * The caller's saved default collection (user settings), or null. Used to
 * mirror Archivist's write rules in the UI, e.g. who sees the rename pencil
 * (#1074); Archivist still decides.
 */
export const useDefaultCollectionId = (): number | null => {
  const { data } = useQuery({
    queryKey: ["userSettings", "defaultCollectionId"],
    queryFn: async () => (await getUserSettings()).defaultCollectionId,
    staleTime: 60_000,
  });
  return data ?? null;
};
