import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  LibraryEditActions,
  type LibraryEdit,
  type LibraryEditPreview,
  type LibraryEditResult,
} from "@relica/websocket-contracts";
import { portalWs } from "../../../socket";

/**
 * What a library edit (#1340) would change, asked whenever the edit is
 * complete and changes; nothing is written.
 */
export function useLibraryEditPreview(edit: LibraryEdit | null) {
  return useQuery({
    queryKey: ["library-edit-preview", edit],
    queryFn: async (): Promise<LibraryEditPreview> => {
      await portalWs.whenAuthenticated();
      return portalWs.sendRequest(LibraryEditActions.PREVIEW_EDIT, { edit });
    },
    enabled: edit !== null,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
}

/**
 * Makes a previewed library edit. Whatever happened, everything shown about
 * things is asked again: a rename changes names everywhere.
 */
export function useLibraryEditCommit() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (request: {
      edit: LibraryEdit;
      key: string;
    }): Promise<LibraryEditResult> => {
      await portalWs.whenAuthenticated();
      return portalWs.sendRequest(LibraryEditActions.COMMIT_EDIT, request);
    },
    onSettled: () => queryClient.invalidateQueries(),
  });
}
