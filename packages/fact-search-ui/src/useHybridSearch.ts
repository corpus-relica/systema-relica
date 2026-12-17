import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useStores } from "./context/RootStoreContext";
import { RootStore } from "./stores/RootStore";
import { hybridOptions } from "./hybrid";

/**
 * Ranks a typed term with search:hybrid when the host passed
 * `executeHybridSearch` (#1209), and puts the hits in the store for the list.
 * Returns whether it is active: with nothing typed, or without the function,
 * the caller lists fact rows as before (hybrid answers nothing for an empty
 * term, so browsing stays on `executeSearch`).
 */
export function useHybridSearch(term: string): boolean {
  const rootStore: RootStore = useStores();
  const {
    executeHybridSearch,
    mode,
    constraintUID,
    constraintExclude,
    hybridLimit,
  } = rootStore;
  const query = term.trim();
  const active = !!executeHybridSearch && query !== "";
  const options = hybridOptions(
    mode,
    constraintUID,
    constraintExclude,
    hybridLimit,
  );

  const { data, error } = useQuery({
    queryKey: ["hybrid-search", query, options],
    queryFn: () => executeHybridSearch!(query, options),
    enabled: active,
    placeholderData: (previousData) => previousData,
    // A failure shows at once, rather than after three silent retries.
    retry: false,
  });

  useEffect(() => {
    rootStore.hybridActive = active;
    rootStore.hits = active ? data?.hits ?? [] : [];
    rootStore.hybridError =
      active && error ? (error as Error).message || String(error) : null;
  }, [active, data, error, rootStore]);

  // The store outlives the picker: don't leave hits for the next one.
  useEffect(
    () => () => {
      rootStore.hybridActive = false;
      rootStore.hits = [];
      rootStore.hybridError = null;
    },
    [rootStore],
  );

  return active;
}
