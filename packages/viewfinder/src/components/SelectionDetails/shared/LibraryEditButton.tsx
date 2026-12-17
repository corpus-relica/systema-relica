import React, { useEffect, useMemo, useState } from "react";
import { observer } from "mobx-react-lite";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { LocalLibrary as LibraryIcon } from "@mui/icons-material";
import type { LibraryEditResult } from "@relica/websocket-contracts";
import { useStores } from "../../../context/RootStoreContext";
import { EntityPickerModal } from "../../../pages/Modelling/session/EntityPickerModal";
import { useEntityDefinitiveFactCollection } from "../hooks/useCollections";
import {
  useLibraryEditCommit,
  useLibraryEditPreview,
} from "../hooks/useLibraryEdit";
import type { NamedRef } from "./EntityRefList";
import {
  EDIT_LABEL,
  EditDraft,
  editOf,
  editsFor,
  factLine,
  LibraryEditKind,
  offersLibraryEdits,
} from "./libraryEdit";
import { ANYTHING, type Uid } from "@relica/types";

/** 730000 "anything": the kind picker lists every kind below it. */

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** Waits `ms` after the last change before passing a value on. */
function useSettled<T>(value: T, ms = 400): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

const LibraryEditDialog: React.FC<{
  uid: Uid;
  name: string;
  kind: LibraryEditKind;
  /** The kind's supertypes, or the individual's kinds: what it moves from. */
  parents: NamedRef[];
  onClose: (result?: LibraryEditResult) => void;
}> = ({ uid, name, kind, parents, onClose }) => {
  const [draft, setDraft] = useState<EditDraft>({
    kind,
    name,
    fromUid: parents.length === 1 ? parents[0].uid : null,
    toUid: null,
    definition: "",
  });
  const [toName, setToName] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const edit = useSettled(useMemo(() => editOf(uid, draft), [uid, draft]));
  const preview = useLibraryEditPreview(edit);
  const commit = useLibraryEditCommit();
  const result = commit.data;
  const reasons = preview.data?.reasons ?? [];
  const current = editOf(uid, draft);
  const ready =
    !!preview.data?.key &&
    reasons.length === 0 &&
    JSON.stringify(current) === JSON.stringify(preview.data.edit) &&
    !commit.isPending;

  const confirm = () => {
    if (!preview.data?.key) return;
    commit.mutate(
      { edit: preview.data.edit, key: preview.data.key },
      {
        onSuccess: (answer) => {
          if (answer.outcome === "written") onClose(answer);
        },
      },
    );
  };

  const title =
    kind === "rename"
      ? `Rename “${name}” in the library`
      : kind === "move"
        ? `Move “${name}” under another supertype`
        : `Reclassify “${name}”`;

  return (
    <Dialog open onClose={() => onClose()} maxWidth="sm" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent
        sx={{ display: "flex", flexDirection: "column", gap: 1.5, pt: 1 }}
      >
        <Typography variant="body2" color="text.secondary">
          This changes the library, which everyone reads. Methods can't do it;
          this is the deliberate way.
        </Typography>
        {kind === "rename" ? (
          <TextField
            label="New name"
            size="small"
            value={draft.name}
            onChange={(event) =>
              setDraft({ ...draft, name: event.target.value })
            }
            autoFocus
          />
        ) : (
          <>
            <TextField
              select
              label={
                kind === "move" ? "Instead of supertype" : "Instead of kind"
              }
              size="small"
              value={draft.fromUid ?? ""}
              onChange={(event) =>
                setDraft({ ...draft, fromUid: event.target.value || null })
              }
            >
              {parents.map((parent) => (
                <MenuItem key={parent.uid} value={parent.uid}>
                  {parent.name}
                </MenuItem>
              ))}
            </TextField>
            <Button
              variant="outlined"
              size="small"
              onClick={() => setPicking(true)}
            >
              {toName
                ? `${kind === "move" ? "New supertype" : "New kind"}: ${toName}`
                : kind === "move"
                  ? "Pick the new supertype…"
                  : "Pick the new kind…"}
            </Button>
            {kind === "move" && (
              <TextField
                label="Definition (optional)"
                placeholder="that …"
                size="small"
                value={draft.definition}
                onChange={(event) =>
                  setDraft({ ...draft, definition: event.target.value })
                }
                helperText="Left empty, the old definition carries over."
              />
            )}
          </>
        )}

        {preview.isFetching && <CircularProgress size={18} />}
        {preview.error && (
          <Alert severity="error">
            {`Couldn't check it: ${errorText(preview.error)}`}
          </Alert>
        )}
        {preview.data && reasons.length === 0 && (
          <Box>
            {preview.data.renamed && (
              <Typography variant="body2">
                {`${preview.data.renamed.facts} ${preview.data.renamed.facts === 1 ? "fact" : "facts"} will read “${preview.data.renamed.to}” instead of “${preview.data.renamed.from}”.`}
              </Typography>
            )}
            {preview.data.wouldCreate.map((row, i) => (
              <Typography key={`c${i}`} variant="body2">
                {`Adds: ${factLine(row)}`}
              </Typography>
            ))}
            {preview.data.wouldDelete.map((row, i) => (
              <Typography key={`d${i}`} variant="body2">
                {`Removes: ${factLine(row)}`}
              </Typography>
            ))}
          </Box>
        )}
        {reasons.length > 0 && (
          <Alert severity="warning">
            {reasons.map((reason) => (
              <div key={reason}>{reason}</div>
            ))}
          </Alert>
        )}
        {result && result.outcome !== "written" && (
          <Alert
            severity={result.outcome === "uncertain" ? "warning" : "error"}
          >
            {result.message}
          </Alert>
        )}
        {commit.error && (
          <Alert severity="error">
            {`It wasn't written: ${errorText(commit.error)}`}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={() => onClose()}>Cancel</Button>
        <Button variant="contained" disabled={!ready} onClick={confirm}>
          {commit.isPending ? "Writing…" : "Change the library"}
        </Button>
      </DialogActions>
      <EntityPickerModal
        open={picking}
        constraintUid={ANYTHING}
        picker="kinds"
        onPick={(picked) => {
          setDraft({ ...draft, toUid: picked.uid });
          setToName(picked.name);
          setPicking(false);
        }}
        onClose={() => setPicking(false)}
      />
    </Dialog>
  );
};

/**
 * The panel's library edits (#1340): an admin's button on a thing defined
 * in the library. Nobody else sees it.
 */
export const LibraryEditButton: React.FC<{
  uid: Uid;
  name: string;
  nature: "kind" | "individual";
  parents: NamedRef[];
}> = observer(({ uid, name, nature, parents }) => {
  const { authStore } = useStores();
  const { data: definitive } = useEntityDefinitiveFactCollection(uid);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [editing, setEditing] = useState<LibraryEditKind | null>(null);

  if (
    !offersLibraryEdits(authStore.isAdmin === true, definitive?.collection_uid)
  ) {
    return null;
  }

  return (
    <>
      <IconButton
        size="small"
        onClick={(event) => setAnchor(event.currentTarget)}
        sx={{ color: "text.secondary" }}
        title="Change this library thing"
        data-testid="library-edit-button"
      >
        <LibraryIcon fontSize="small" />
      </IconButton>
      <Menu
        anchorEl={anchor}
        open={anchor !== null}
        onClose={() => setAnchor(null)}
      >
        {editsFor(nature).map((kind) => (
          <MenuItem
            key={kind}
            disabled={kind !== "rename" && parents.length === 0}
            onClick={() => {
              setAnchor(null);
              setEditing(kind);
            }}
          >
            {EDIT_LABEL[kind]}
          </MenuItem>
        ))}
      </Menu>
      {editing && (
        <LibraryEditDialog
          uid={uid}
          name={name}
          kind={editing}
          parents={parents}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
});
