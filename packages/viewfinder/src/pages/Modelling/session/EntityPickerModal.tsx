import { Box, Button, Modal } from "@mui/material";
import FactSearchUI from "@relica/fact-search-ui";
import type { EntityRef } from "@relica/types";
import { portalWs } from "../../../socket";
import { useStores } from "../../../context/RootStoreContext";
import { useFactSearchUIFunctions } from "../../../hooks/useFactSearchUIFunctions";
import { PickerKind, pickerSettings } from "../pickerSettings";
import { picked } from "../ui/FormParts";
import type { Uid } from "@relica/types";

/**
 * The search a session field opens (#1169): the fact-search picker, limited
 * to the kinds under `constraintUid` (the kind included, #1104), their
 * individuals, or their values (#1209). Whatever is picked comes back as an
 * entity reference.
 */
export function EntityPickerModal({
  open,
  constraintUid,
  initialQuery,
  picker = "kinds",
  onPick,
  onClose,
}: {
  open: boolean;
  constraintUid?: Uid;
  initialQuery?: string;
  picker?: PickerKind;
  onPick: (entity: EntityRef) => void;
  onClose: () => void;
}) {
  const rootStore = useStores();
  const {
    executeSearch,
    executeHybridSearch,
    executeUidSearch,
    getCollections,
    executeQuery,
    validateQuery,
  } = useFactSearchUIFunctions(portalWs);

  return (
    <Modal open={open} onClose={onClose}>
      <Box sx={{ bgcolor: "gray", border: "2px solid #000", p: 2 }}>
        {open && (
          <FactSearchUI
            {...pickerSettings(constraintUid ?? null, picker)}
            // A bounded height lets the results scroll inside the modal.
            height="75vh"
            initialQuery={initialQuery ?? ""}
            callback={(result: any) => {
              const entity = picked(result);
              if (entity) onPick({ ...entity, isDraft: false });
              onClose();
            }}
            token={rootStore.authStore.token}
            executeSearch={executeSearch}
            // A typed term is ranked by search:hybrid (#1209).
            executeHybridSearch={executeHybridSearch}
            executeUidSearch={executeUidSearch}
            getCollections={getCollections}
            executeQuery={executeQuery}
            validateQuery={validateQuery}
          />
        )}
        <Button onClick={onClose}>Close</Button>
      </Box>
    </Modal>
  );
}
