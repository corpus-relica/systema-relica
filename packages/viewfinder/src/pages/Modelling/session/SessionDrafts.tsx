import { createContext, useContext } from "react";
import { Box, Button, Paper, Typography } from "@mui/material";
import EditIcon from "@mui/icons-material/Edit";
import type { StepViewModel } from "@relica/types";
import { isEntityRef } from "./sessionValues";
import type { Uid } from "@relica/types";

/**
 * The things this session has defined along the way, each of them reopenable
 * (EDIT_DRAFT): its procedure again, with the values it had. Only finished
 * drafts no frame on the stack is defining; the root is changed by going back.
 */
export function SessionDrafts({
  viewModel,
  disabled,
  onEdit,
}: {
  viewModel: StepViewModel;
  disabled?: boolean;
  onEdit: (uid: Uid) => void;
}) {
  const editable = editableDrafts(viewModel);
  if (editable.length === 0) return null;
  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Typography variant="subtitle2">Defined in this session</Typography>
      <Typography
        variant="caption"
        color="text.secondary"
        sx={{ display: "block", mb: 1 }}
      >
        Open one to change it; you come back here when it is done.
      </Typography>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
        {editable.map((draft) => (
          <Button
            key={draft.uid}
            size="small"
            variant="outlined"
            color="secondary"
            startIcon={<EditIcon />}
            disabled={disabled}
            onClick={() => onEdit(draft.uid)}
          >
            {draft.name || "(unnamed)"} · {draft.category}
          </Button>
        ))}
      </Box>
    </Paper>
  );
}

/** Finished drafts that no frame on the stack is defining. */
export function editableDrafts(viewModel: StepViewModel) {
  const open = new Set(viewModel.stack.map((frame) => frame.subjectUid));
  return viewModel.drafts.filter(
    (draft) => draft.complete && !open.has(draft.uid),
  );
}

/**
 * Lets a draft's chip in any field reopen it: the step provides which drafts
 * can be reopened and how, the chips read it.
 */
export const EditDraftContext = createContext<{
  editable: ReadonlySet<Uid>;
  onEdit: (uid: Uid) => void;
}>({ editable: new Set(), onEdit: () => {} });

/** The chip props that make a finished draft's chip open it. */
export function useDraftChipEdit(value: unknown) {
  const { editable, onEdit } = useContext(EditDraftContext);
  const uid = isEntityRef(value) && value.isDraft ? value.uid : undefined;
  if (uid === undefined || !editable.has(uid)) return {};
  return {
    onClick: () => onEdit(uid),
    icon: <EditIcon fontSize="small" />,
    title: "Open it to change it",
    clickable: true,
  };
}
