import { useState } from "react";
import {
  CircularProgress,
  IconButton,
  InputAdornment,
  Tooltip,
} from "@mui/material";
import { AutoAwesome as AutoAwesomeIcon } from "@mui/icons-material";
import { conjureDefinitionViaWebSocket } from "../../../CCClient";
import type { Uid } from "@relica/types";

/**
 * Asks NOUS to propose a definition for a new kind (#1110): the
 * discriminator clause ("that …") under the picked supertype, which the form
 * stores as the partial definition. Shared by the kind forms; put it in the
 * definition field's `InputProps.endAdornment`.
 *
 * `newSupertype` is a supertype the form is still defining (#1111), e.g. the
 * new aspect kind whose values are being defined; `supertypeUid` is then
 * the picked supertype it sits under.
 */
export default function SuggestDefinition({
  supertypeUid,
  kindName,
  newSupertype,
  onSuggest,
  onNote,
}: {
  /** Null until a supertype is picked. */
  supertypeUid: Uid | null;
  kindName: string;
  newSupertype?: { name: string; definition: string };
  /** Receives the proposed clause. */
  onSuggest: (clause: string) => void;
  /** Receives why nothing was proposed, or null when something was. */
  onNote: (note: string | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const ready =
    supertypeUid !== null &&
    kindName.trim() !== "" &&
    (!newSupertype || newSupertype.name.trim() !== "");

  const suggest = async () => {
    if (supertypeUid === null) return;
    setBusy(true);
    onNote(null);
    try {
      const clause = (
        await conjureDefinitionViaWebSocket(
          supertypeUid,
          kindName.trim(),
          newSupertype && {
            name: newSupertype.name.trim(),
            definition: newSupertype.definition.trim(),
          },
        )
      ).trim();
      if (clause) onSuggest(clause);
      else onNote("NOUS has no suggestion for this one");
    } catch {
      onNote("Couldn't get a suggestion from NOUS");
    } finally {
      setBusy(false);
    }
  };

  return (
    <InputAdornment position="end">
      <Tooltip
        title={
          ready
            ? "Ask NOUS to propose a definition"
            : "Give a name and a supertype first"
        }
      >
        <span>
          <IconButton
            size="small"
            onClick={suggest}
            disabled={!ready || busy}
            aria-label="Suggest a definition"
          >
            {busy ? (
              <CircularProgress size={18} />
            ) : (
              <AutoAwesomeIcon fontSize="small" />
            )}
          </IconButton>
        </span>
      </Tooltip>
    </InputAdornment>
  );
}
