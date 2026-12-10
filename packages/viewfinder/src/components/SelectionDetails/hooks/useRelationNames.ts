import { useQuery } from "@tanstack/react-query";
import { portalWs } from "../../../socket";
import { FactActions } from "@relica/websocket-contracts";
import type { Uid } from "@relica/types";

export interface RelationForm {
  label: string;
  isInverse: boolean;
}

export interface RelationNamesResult {
  forms: RelationForm[];
}

/**
 * Fetch a relation KIND's surface forms (#832) as a stable ordered list:
 * canonical + synonyms (1981) then inverse phrases (1986). The canonical name
 * is resolved server-side (from the kind's definitional facts), so the list is
 * stable regardless of the fact's current re-expressed `rel_type_name`.
 *
 * Cached per rel_type_uid with a 5-minute stale time: a kind's surface forms
 * change only when the ontology is edited, not on every user action.
 */
export const useRelationNames = (relTypeUid: Uid | null) => {
  return useQuery<RelationNamesResult>({
    queryKey: ["relationNames", relTypeUid],
    queryFn: async (): Promise<RelationNamesResult> => {
      if (!relTypeUid) return { forms: [] };
      const result: any = await portalWs.sendRequest(
        FactActions.GET_RELATION_NAMES,
        { uid: relTypeUid },
      );
      return {
        forms: Array.isArray(result?.forms) ? result.forms : [],
      };
    },
    enabled: !!relTypeUid,
    staleTime: 5 * 60 * 1000,
    placeholderData: { forms: [] },
  });
};
