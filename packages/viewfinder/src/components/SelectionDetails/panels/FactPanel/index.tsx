import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Box,
  Typography,
  Stack,
  Button,
  IconButton,
  TextField,
  Modal,
} from "@mui/material";
import {
  Edit as EditIcon,
  Delete as DeleteIcon,
  CheckCircle as ValidateIcon,
  Close as CloseIcon,
  Code as CodeIcon,
  Check as CheckIcon,
  SyncAlt as SyncAltIcon,
  SwapHoriz as SwapHorizIcon,
  ChangeCircle as ChangeCircleIcon,
} from "@mui/icons-material";
import { useStore } from "react-admin";
import {
  PanelChrome,
  FactTriple,
  UIDChip,
  ValidationIndicator,
  PropertyList,
  CollectionDropdown,
  DefinitionDisplay,
  MethodDefinitionDisplay,
  RelatedFactsTable,
} from "../../shared";
import {
  useFactDetails,
  useFactValidation,
  useRelatedFacts,
  useEntityRenameMutation,
  useDefaultCollectionId,
  useOwnedCollectionIds,
  useFactReExpressMutation,
  useRelationNames,
  useRequiredRoles,
} from "../../hooks";
import {
  useAllCollections,
  useFactCollectionMutation,
} from "../../hooks/useCollections";
import { FactActions } from "@relica/websocket-contracts";
import {
  CLASSIFICATION,
  type Fact,
  QUALIFICATION,
  SPECIALIZATION,
  type Uid,
} from "@relica/types";
import FactSearchUI from "@relica/fact-search-ui";
import { portalWs } from "../../../../socket";
import { useFactSearchUIFunctions } from "../../../../hooks/useFactSearchUIFunctions";
import { useStores } from "../../../../context/RootStoreContext";
import { canWriteFact, moveTargets } from "./factWriteRule";
import { factDates } from "./factDates";
import { pathUid } from "../../../../utils/pathUid";

// Relation quintessential root — its subtype cone is "all kinds of relation".
const RELATION_ROOT_UID = "2850";

/**
 * Relation types whose facts carry the entity's canonical name (or a term) in
 * lh_object_name, so the LH name is editable from this panel (#833):
 * 1146 specialization, 1225 classification, 1726, 1981 synonym, 6066 base
 * phrase (#17), 1986 inverse.
 */
const RENAMEABLE_REL_TYPES = new Set<Uid>([
  SPECIALIZATION,
  CLASSIFICATION,
  QUALIFICATION,
  "1981",
  "6066",
  "1986",
]);

/**
 * FactPanel displays comprehensive details when a user selects an edge (fact) in the graph view.
 *
 * Layout:
 * ├── Header: Fact UID, relation type, validation status
 * ├── Fact Triple: LH → REL → RH (clickable navigation)
 * ├── Metadata Section: dates, creator, status
 * ├── Collection Assignment: current + inline editor
 * ├── Partial Definition: editable text
 * ├── Related Facts: other facts in context
 * └── Actions: edit, delete, validate, move collection
 */
export const FactPanel: React.FC = () => {
  const navigate = useNavigate();

  // Get selected fact UID from selection state
  const [selectedEdges, setSelectedEdges] = useStore("selectedEdges", []);
  const [selectedEdge, setSelectedEdge] = useStore("selectedEdge");

  // Use the single selected edge (priority: selectedEdge > selectedEdges[0])
  const factUid = selectedEdge || selectedEdges[0] || null;

  // Fetch fact details
  const { data: fact, isLoading, error } = useFactDetails(factUid);

  console.log("$$$$$$$$$$$$$ FACT PANEL FACT UID $$$$$$$$$$$$$$", factUid);
  console.log(fact);

  // Fetch fact validation status
  const { data: validation, refetch: revalidate } = useFactValidation(fact);

  // Fetch related facts
  const { data: relatedFacts = [] } = useRelatedFacts(fact);

  // Collection management hooks
  const { data: allCollections = [] } = useAllCollections();
  const { updateFactCollection, isUpdating } = useFactCollectionMutation();

  // Local state for editing modes
  const [editingDefinition, setEditingDefinition] = useState(false);

  // LH-name (canonical name) inline edit state (#833)
  const [editingLhName, setEditingLhName] = useState(false);
  const [lhNameDraft, setLhNameDraft] = useState("");
  const { renameEntity, isRenaming, renameError, resetRenameError } =
    useEntityRenameMutation(factUid);
  const defaultCollectionId = useDefaultCollectionId();
  const ownedCollectionIds = useOwnedCollectionIds();

  // Relation-name cycling (#832): step through the relation's surface forms —
  // the fact's current name + synonyms (1981) + inverse phrases (1986). Hooks
  // must run before the early returns below, so they read the nullable `fact`.
  const { reExpress, isReExpressing } = useFactReExpressMutation(factUid);
  const { data: relationNames } = useRelationNames(
    (fact as Fact | null)?.rel_type_uid ?? null,
  );
  // Stable, server-ordered list of the relation kind's surface forms (canonical
  // + synonyms, then inverse phrases). The order is FIXED (independent of the
  // fact's current name), so deriving the active position from the live name
  // (below) lets the cycle advance through every form.
  const allRelNames = relationNames?.forms ?? [];

  // Played roles (#949): the relation kind's effective required role-1/role-2
  // (#841 walk) — displayed for every fact; per-fact slots override below.
  const { data: requiredRoles } = useRequiredRoles(
    (fact as Fact | null)?.rel_type_uid ?? null,
  );

  // Relation-type swap (#838): fact-search-ui prop functions + auth token to
  // launch a picker CONSTRAINED to the relation cone (2850 = kinds of relation),
  // plus the picker's open state. Hooks must run before the early returns below.
  const { authStore } = useStores();
  const authToken = authStore.token;
  const {
    executeSearch,
    executeHybridSearch,
    executeUidSearch,
    getCollections,
    executeQuery,
    validateQuery,
  } = useFactSearchUIFunctions(portalWs);
  const [relTypePickerOpen, setRelTypePickerOpen] = useState(false);

  const handleClose = () => {
    setSelectedEdge(null);
    setSelectedEdges([]);
  };

  // Handle entity navigation
  const handleEntityClick = (uid: Uid) => {
    console.log("Navigate to entity:", uid);
    // TODO: Implement entity navigation
  };

  // Handle fact actions
  const handleEdit = () => {
    console.log("Edit fact:", factUid);
    // TODO: Implement fact editing
  };

  const handleDelete = () => {
    console.log("Delete fact:", factUid);
    // TODO: Implement fact deletion using FactActions.DELETE
  };

  const handleValidate = () => {
    if (!fact) return;
    revalidate();
  };

  // Handle definition update
  const handleDefinitionUpdate = (
    factUid: Uid,
    partial: string,
    full: string,
  ) => {
    console.log("Update definition for fact:", factUid, { partial, full });
    // TODO: Implement definition update using FactActions.UPDATE
  };

  // Move the fact to another collection; null makes it global, which only
  // admins are offered (#1051). Archivist names the collection and decides.
  const handleCollectionChange = (collectionUid: Uid | null) => {
    if (!fact || !factUid) return;
    updateFactCollection({ factUid, collectionUid });
  };

  // Loading state
  if (isLoading) {
    return (
      <PanelChrome title="Fact Details" subtitle="Loading...">
        <Box sx={{ p: 2 }}>
          <Typography>Loading fact details...</Typography>
        </Box>
      </PanelChrome>
    );
  }

  // Error state
  if (error) {
    return (
      <PanelChrome title="Fact Details" subtitle="Error" onClose={handleClose}>
        <Box sx={{ p: 2 }}>
          <Typography color="error">
            Error loading fact details: {error.message}
          </Typography>
        </Box>
      </PanelChrome>
    );
  }

  // No fact selected
  if (!factUid || !fact) {
    return (
      <PanelChrome
        title="Fact Details"
        subtitle="No fact selected"
        onClose={handleClose}
      >
        <Box sx={{ p: 2 }}>
          <Typography>No fact selected</Typography>
        </Box>
      </PanelChrome>
    );
  }

  // Build fact as typed object for components
  const typedFact = fact as Fact;

  // The edit controls mirror Archivist's update rule (#1051): the fact sits
  // in the caller's default collection or one they own (#1288), or the
  // caller is an admin; a global fact is for admins. Archivist still decides.
  const caller = {
    isAdmin: authStore.isAdmin === true,
    defaultCollectionId,
    ownedCollectionIds,
  };
  const canWrite = canWriteFact(typedFact, caller);
  const targets = moveTargets(allCollections, caller);

  // The LH entity name is shown on naming/term facts (#833). The pencil uses
  // the same rule, which is also Archivist's rename rule for this fact
  // (#1074); Archivist still checks every defining fact, collections,
  // methods and system kinds.
  const isRenameable = RENAMEABLE_REL_TYPES.has(typedFact.rel_type_uid);
  const canRename = canWrite;

  const handleStartLhNameEdit = () => {
    resetRenameError();
    setLhNameDraft(typedFact.lh_object_name || "");
    setEditingLhName(true);
  };

  const handleCancelLhNameEdit = () => {
    setEditingLhName(false);
    setLhNameDraft("");
  };

  const handleConfirmLhNameEdit = () => {
    const next = lhNameDraft.trim();
    if (!next || next === typedFact.lh_object_name) {
      handleCancelLhNameEdit();
      return;
    }
    renameEntity(
      { entityUid: typedFact.lh_object_uid, newName: next },
      { onSuccess: () => setEditingLhName(false) },
    );
  };

  // Active cycle position is derived from the fact's live rel_type_name, so it
  // stays correct across re-expressions and broadcast refetches (no separate
  // counter to drift).
  const currentRelIndex = Math.max(
    0,
    allRelNames.findIndex((x) => x.label === typedFact.rel_type_name),
  );
  const currentRelName = allRelNames[currentRelIndex] ?? {
    label: typedFact.rel_type_name,
    isInverse: false,
  };

  // Cycle to the next surface form for this relation (#832). The lh/rh + role
  // swap happens ONLY when crossing between a forward form (canonical/synonym)
  // and an inverse phrase — so returning to a forward form restores canonical
  // orientation, and stepping between two inverse (or two forward) phrases does
  // NOT double-swap. The swap is relative to the fact's CURRENT lh/rh, which
  // already reflects the previous form's orientation. Scope is THIS fact only.
  const handleCycleRelName = () => {
    if (allRelNames.length <= 1 || isReExpressing) return;
    const nextIndex = (currentRelIndex + 1) % allRelNames.length;
    const chosen = allRelNames[nextIndex];
    const shouldSwap = currentRelName.isInverse !== chosen.isInverse;

    if (shouldSwap) {
      reExpress({
        rel_type_name: chosen.label,
        lh_object_uid: typedFact.rh_object_uid,
        lh_object_name: typedFact.rh_object_name,
        rh_object_uid: typedFact.lh_object_uid,
        rh_object_name: typedFact.lh_object_name,
        lh_role_uid: typedFact.rh_role_uid ?? null,
        lh_role_name: typedFact.rh_role_name ?? null,
        rh_role_uid: typedFact.lh_role_uid ?? null,
        rh_role_name: typedFact.lh_role_name ?? null,
      });
    } else {
      reExpress({ rel_type_name: chosen.label });
    }
  };

  // Literal direction swap (#837): exchange lh ↔ rh OBJECTS only, keeping
  // rel_type_uid, rel_type_name AND the role slots unchanged. role-1/role-2
  // belong to the relation's slot positions, so the roles stay with position —
  // this INVERTS the fact's meaning (the opposite assertion), which is distinct
  // from #832's inverse-phrase cycle (objects + roles + name → meaning preserved).
  // rel_type_name and roles are omitted from the payload so updateFact's merge
  // retains them; the edge reverses purely from the source/target swap. THIS fact.
  const handleSwapDirection = () => {
    if (isReExpressing) return;
    reExpress({
      lh_object_uid: typedFact.rh_object_uid,
      lh_object_name: typedFact.rh_object_name,
      rh_object_uid: typedFact.lh_object_uid,
      rh_object_name: typedFact.lh_object_name,
    });
  };

  // Relation-type swap (#838): change the fact's relation to a different relation
  // KIND, chosen from a fact-search-ui picker constrained to the relation cone
  // (2850). In constrained mode the rows are the kinds' defining facts, so the
  // picked relation kind arrives as the row's lh_object — hence rel_type_uid ←
  // res.lh_object_uid, rel_type_name ← res.lh_object_name. The old role slots were
  // declared by the PREVIOUS relation kind and don't apply to the new one, so they
  // are cleared to null (roles are a function of the relation kind; clearing
  // matches the corpus norm where role slots are unspecified). lh/rh objects are
  // unchanged; the edge relabels to the new relation. THIS fact only.
  const handleSelectRelationType = (res: any) => {
    setRelTypePickerOpen(false);
    if (!res || isReExpressing) return;
    reExpress({
      rel_type_uid: res.lh_object_uid,
      rel_type_name: res.lh_object_name,
      lh_role_uid: null,
      lh_role_name: null,
      rh_role_uid: null,
      rh_role_name: null,
    });
  };

  // Played roles (#949): shown for EVERY fact from the relation kind's required
  // role-1/role-2, with a populated per-fact role slot overriding its side.
  // Both bind to the relation's CANONICAL orientation, so when the fact's
  // current surface form is an inverse (1986) phrase the placement crosses:
  // the LH display side holds the canonical role-2 player, so it shows
  // rh_role slot ?? kind role-2 (and vice versa). Before relationNames
  // resolves, isInverse defaults false → straight display, correcting once
  // the forms load.
  const kindRole1 = requiredRoles?.role1 ?? null;
  const kindRole2 = requiredRoles?.role2 ?? null;
  const lhRoleSlot =
    typedFact.lh_role_uid != null || typedFact.lh_role_name
      ? {
          uid: typedFact.lh_role_uid ?? null,
          name: typedFact.lh_role_name ?? null,
        }
      : null;
  const rhRoleSlot =
    typedFact.rh_role_uid != null || typedFact.rh_role_name
      ? {
          uid: typedFact.rh_role_uid ?? null,
          name: typedFact.rh_role_name ?? null,
        }
      : null;
  const rolesReversed = currentRelName.isInverse;

  // Prepare data for shared components
  const factTripleData = {
    leftEntity: {
      uid: typedFact.lh_object_uid,
      name: typedFact.lh_object_name || `Entity ${typedFact.lh_object_uid}`,
    },
    relation: {
      uid: typedFact.rel_type_uid,
      name: typedFact.rel_type_name || `Relation ${typedFact.rel_type_uid}`,
    },
    rightEntity: {
      uid: typedFact.rh_object_uid,
      name: typedFact.rh_object_name || `Entity ${typedFact.rh_object_uid}`,
    },
    leftRole: rolesReversed ? rhRoleSlot ?? kindRole2 : lhRoleSlot ?? kindRole1,
    rightRole: rolesReversed
      ? lhRoleSlot ?? kindRole1
      : rhRoleSlot ?? kindRole2,
    factUid: typedFact.fact_uid,
  };

  const properties = [
    { key: "Fact UID", value: typedFact.fact_uid, type: "uid" as const },
    {
      key: "Relation Type",
      value: typedFact.rel_type_name || "Unknown",
      type: "text" as const,
    },
    {
      key: "Author",
      value: typedFact.author || "Unknown",
      type: "text" as const,
    },
    ...factDates(typedFact),
    {
      key: "Approval Status",
      value: typedFact.approval_status || "Pending",
      type: "text" as const,
    },
    ...(typedFact.language
      ? [{ key: "Language", value: typedFact.language, type: "text" as const }]
      : []),
    ...(typedFact.lh_context_name
      ? [
          {
            key: "LH Context",
            value: typedFact.lh_context_name,
            type: "text" as const,
          },
        ]
      : []),
    ...(typedFact.validity_context_name
      ? [
          {
            key: "Validity Context",
            value: typedFact.validity_context_name,
            type: "text" as const,
          },
        ]
      : []),
    ...(typedFact.lh_role_name
      ? [
          {
            key: "LH Role",
            value: typedFact.lh_role_name,
            type: "text" as const,
          },
        ]
      : []),
    ...(typedFact.rh_role_name
      ? [
          {
            key: "RH Role",
            value: typedFact.rh_role_name,
            type: "text" as const,
          },
        ]
      : []),
    ...(typedFact.uom_name
      ? [
          {
            key: "Unit of Measure",
            value: typedFact.uom_name,
            type: "text" as const,
          },
        ]
      : []),
    ...(typedFact.sequence != null
      ? [
          {
            key: "Sequence",
            value: typedFact.sequence,
            type: "number" as const,
          },
        ]
      : []),
    ...(typedFact.reference
      ? [
          {
            key: "Reference",
            value: typedFact.reference,
            type: "text" as const,
          },
        ]
      : []),
  ];

  // Get the currently selected collection UID
  const selectedCollectionUid = typedFact.collection_uid || null;

  const definitions = [
    {
      fact_uid: typedFact.fact_uid,
      partial_definition: typedFact.partial_definition || "",
      full_definition: typedFact.full_definition || "",
    },
  ];

  // Detect method definition 1225 facts by trying to parse full_definition as JSON with a dsl key
  let parsedMethodDef: {
    dsl: string;
    params: any[];
    returns?: any[];
    description?: string;
  } | null = null;
  if (typedFact.rel_type_uid === CLASSIFICATION && typedFact.full_definition) {
    try {
      const parsed =
        typeof typedFact.full_definition === "string"
          ? JSON.parse(typedFact.full_definition)
          : typedFact.full_definition;
      if (parsed?.dsl) {
        parsedMethodDef = parsed;
      }
    } catch {
      // Not JSON — render as plain text definition
    }
  }

  // Determine validation status for UI
  const getValidationStatus = ():
    | "loading"
    | "success"
    | "error"
    | "warning" => {
    if (!validation) return "loading";
    return validation.valid ? "success" : "error";
  };

  // Action buttons for panel header
  const headerActions = [
    <ValidationIndicator
      key="validation"
      status={getValidationStatus()}
      tooltip={validation?.message || "Validating fact..."}
    />,
    <IconButton key="edit" size="small" onClick={handleEdit} title="Edit fact">
      <EditIcon fontSize="small" />
    </IconButton>,
    <IconButton
      key="validate"
      size="small"
      onClick={handleValidate}
      title="Validate fact"
    >
      <ValidateIcon fontSize="small" />
    </IconButton>,
    <IconButton
      key="delete"
      size="small"
      onClick={handleDelete}
      title="Delete fact"
    >
      <DeleteIcon fontSize="small" />
    </IconButton>,
  ];

  return (
    <PanelChrome
      title="Fact Details"
      subtitle={`${typedFact.rel_type_name || "Relation"} (${factUid})`}
      onClose={handleClose}
      actions={headerActions}
    >
      <Stack spacing={3} sx={{ p: 2 }}>
        {/* Fact UID Display */}
        <Box>
          <UIDChip uid={factUid} label="Fact" copyable={true} />
        </Box>

        {/* Fact Triple Display */}
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
            Fact Triple
          </Typography>

          {/* Editable LH entity (canonical) name — naming/term facts only (#833) */}
          {isRenameable && (
            <Box sx={{ mb: 1.5 }}>
              <Typography
                variant="caption"
                sx={{ color: "text.secondary", display: "block", mb: 0.5 }}
              >
                LH Entity Name
              </Typography>
              {editingLhName ? (
                <Stack direction="row" spacing={1} alignItems="center">
                  <TextField
                    size="small"
                    value={lhNameDraft}
                    onChange={(e) => setLhNameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleConfirmLhNameEdit();
                      if (e.key === "Escape") handleCancelLhNameEdit();
                    }}
                    disabled={isRenaming}
                    autoFocus
                    fullWidth
                  />
                  <IconButton
                    size="small"
                    onClick={handleConfirmLhNameEdit}
                    disabled={isRenaming}
                    title="Confirm rename"
                  >
                    <CheckIcon fontSize="small" />
                  </IconButton>
                  <IconButton
                    size="small"
                    onClick={handleCancelLhNameEdit}
                    disabled={isRenaming}
                    title="Cancel"
                  >
                    <CloseIcon fontSize="small" />
                  </IconButton>
                </Stack>
              ) : (
                <Stack direction="row" spacing={1} alignItems="center">
                  <Typography variant="body2">
                    {typedFact.lh_object_name ||
                      `Entity ${typedFact.lh_object_uid}`}
                  </Typography>
                  {canRename && (
                    <IconButton
                      size="small"
                      onClick={handleStartLhNameEdit}
                      title="Rename entity (updates everywhere this entity is named)"
                    >
                      <EditIcon fontSize="small" />
                    </IconButton>
                  )}
                </Stack>
              )}
              {renameError && (
                <Typography
                  variant="caption"
                  sx={{ color: "error.main", mt: 0.5, display: "block" }}
                >
                  {renameError}
                </Typography>
              )}
              {isRenaming && (
                <Typography
                  variant="caption"
                  sx={{ color: "text.secondary", mt: 0.5, display: "block" }}
                >
                  Renaming…
                </Typography>
              )}
            </Box>
          )}

          {/* Literal direction swap: reverse lh/rh objects, invert meaning (#837) */}
          {canWrite && (
            <Box sx={{ mb: 1.5 }}>
              <Typography
                variant="caption"
                sx={{ color: "text.secondary", display: "block", mb: 0.5 }}
              >
                Direction
              </Typography>
              <Stack direction="row" spacing={1} alignItems="center">
                <IconButton
                  size="small"
                  onClick={handleSwapDirection}
                  disabled={isReExpressing}
                  title="Swap direction (reverse lh/rh — inverts the fact's meaning)"
                >
                  <SwapHorizIcon fontSize="small" />
                </IconButton>
                <Typography variant="caption" sx={{ color: "text.secondary" }}>
                  Reverse lh/rh (keeps relation type &amp; roles)
                </Typography>
              </Stack>
            </Box>
          )}

          {/* Relation-name cycling: canonical + synonyms + inverse phrases (#832) */}
          {canWrite && allRelNames.length > 1 && (
            <Box sx={{ mb: 1.5 }}>
              <Typography
                variant="caption"
                sx={{ color: "text.secondary", display: "block", mb: 0.5 }}
              >
                Relation Name
              </Typography>
              <Stack direction="row" spacing={1} alignItems="center">
                <Typography
                  variant="body2"
                  sx={{
                    fontStyle: currentRelName.isInverse ? "italic" : "normal",
                  }}
                >
                  {currentRelName.label || typedFact.rel_type_name}
                </Typography>
                <IconButton
                  size="small"
                  onClick={handleCycleRelName}
                  disabled={isReExpressing || allRelNames.length <= 1}
                  title={`Cycle relation name (${currentRelIndex + 1}/${
                    allRelNames.length
                  })${currentRelName.isInverse ? " — inverse (reverses edge)" : ""}`}
                >
                  <SyncAltIcon fontSize="small" />
                </IconButton>
                <Typography variant="caption" sx={{ color: "text.secondary" }}>
                  {currentRelIndex + 1}/{allRelNames.length}
                </Typography>
              </Stack>
              {isReExpressing && (
                <Typography
                  variant="caption"
                  sx={{ color: "text.secondary", mt: 0.5, display: "block" }}
                >
                  Updating…
                </Typography>
              )}
            </Box>
          )}

          {/* Relation-type swap: pick a different relation KIND (#838) */}
          {canWrite && (
            <Box sx={{ mb: 1.5 }}>
              <Typography
                variant="caption"
                sx={{ color: "text.secondary", display: "block", mb: 0.5 }}
              >
                Relation Type
              </Typography>
              <Stack direction="row" spacing={1} alignItems="center">
                <IconButton
                  size="small"
                  onClick={() => setRelTypePickerOpen(true)}
                  disabled={isReExpressing}
                  title="Change relation type (pick a different relation kind)"
                >
                  <ChangeCircleIcon fontSize="small" />
                </IconButton>
                <Typography variant="caption" sx={{ color: "text.secondary" }}>
                  Change relation kind (clears role slots)
                </Typography>
              </Stack>
            </Box>
          )}

          {/* Constrained picker: relation kinds only (cone of 2850) (#838) */}
          <Modal
            open={relTypePickerOpen}
            onClose={() => setRelTypePickerOpen(false)}
            aria-labelledby="rel-type-picker-title"
          >
            <Box
              sx={{
                position: "absolute",
                top: "50%",
                left: "50%",
                transform: "translate(-50%, -50%)",
                width: "80vw",
                maxWidth: 900,
                bgcolor: "background.paper",
                color: "text.primary",
                border: 1,
                borderColor: "divider",
                p: 2,
                // Force dark styling on fact-search-ui's bundled MUI components
                "& .MuiOutlinedInput-root": {
                  color: "text.primary",
                  "& fieldset": { borderColor: "divider" },
                  "&:hover fieldset": { borderColor: "text.secondary" },
                  "& input": { color: "inherit" },
                },
                "& .MuiInputLabel-root": { color: "text.secondary" },
                "& .MuiInputBase-input": { color: "text.primary" },
                "& .MuiSelect-select": { color: "text.primary" },
                "& .MuiSelect-icon": { color: "text.secondary" },
                "& .MuiButton-root": { color: "text.primary" },
                "& .MuiTypography-root": { color: "inherit" },
                "& .MuiIconButton-root": { color: "text.secondary" },
                "& .MuiTab-root": { color: "text.secondary" },
                "& .MuiTabs-indicator": { bgcolor: "primary.main" },
                "& .MuiChip-root": { color: "text.primary" },
              }}
            >
              <FactSearchUI
                token={authToken}
                mode="constrained"
                constraintUID={RELATION_ROOT_UID}
                constraintLabel="Relation kinds only"
                showModeToggle={false}
                callback={(res: any) => handleSelectRelationType(res)}
                height="80vh"
                executeQuery={executeQuery}
                validateQuery={validateQuery}
                executeSearch={executeSearch}
                // A typed term is ranked by search:hybrid (#1209).
                executeHybridSearch={executeHybridSearch}
                executeUidSearch={executeUidSearch}
                getCollections={getCollections}
              />
              <Button onClick={() => setRelTypePickerOpen(false)}>Close</Button>
            </Box>
          </Modal>

          <FactTriple
            leftEntity={factTripleData.leftEntity}
            relation={factTripleData.relation}
            rightEntity={factTripleData.rightEntity}
            leftRole={factTripleData.leftRole}
            rightRole={factTripleData.rightRole}
            factUid={factTripleData.factUid}
            onEntityClick={handleEntityClick}
          />
        </Box>

        {/* Metadata Section */}
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
            Metadata
          </Typography>
          <PropertyList
            properties={properties}
            onPropertyUpdate={(key, value) => {
              console.log("Property update:", key, value);
              // TODO: Implement property updates
            }}
          />
        </Box>

        {/* Collection Assignment */}
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
            Collection
          </Typography>
          {canWrite ? (
            <CollectionDropdown
              selectedCollectionUid={selectedCollectionUid}
              onChange={handleCollectionChange}
              disabled={isUpdating}
              label="Fact Collection"
              collections={targets.collections}
              allowNone={targets.allowGlobal}
              noneLabel="No collection (global)"
            />
          ) : (
            <Typography variant="body2">
              {typedFact.collection_name ||
                (selectedCollectionUid
                  ? `Collection ${selectedCollectionUid}`
                  : "No collection (global)")}
            </Typography>
          )}
          {isUpdating && (
            <Typography
              variant="caption"
              sx={{ color: "text.secondary", mt: 0.5, display: "block" }}
            >
              Updating collection...
            </Typography>
          )}
        </Box>

        {/* Definition — structured view for method defs, plain text otherwise */}
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
            Definition
          </Typography>
          {parsedMethodDef ? (
            <>
              <MethodDefinitionDisplay
                name={typedFact.lh_object_name || "Method"}
                factUid={typedFact.fact_uid}
                parsedDefinition={parsedMethodDef}
              />
              <Button
                size="small"
                variant="outlined"
                startIcon={<CodeIcon sx={{ fontSize: "0.8rem" }} />}
                onClick={() =>
                  navigate(
                    `/methods?entityUid=${pathUid(typedFact.lh_object_uid)}`,
                  )
                }
                color="info"
                sx={{
                  mt: 1,
                  fontSize: "0.7rem",
                }}
              >
                Edit in Workspace
              </Button>
            </>
          ) : (
            <DefinitionDisplay
              definitions={definitions}
              editable={true}
              onUpdate={handleDefinitionUpdate}
            />
          )}
        </Box>

        {/* Related Facts Section */}
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
            Related Facts ({relatedFacts.length})
          </Typography>
          {relatedFacts.length > 0 ? (
            <RelatedFactsTable
              facts={relatedFacts.map((fact) => ({
                fact_uid: fact.fact_uid,
                lh_object_uid: fact.lh_object_uid,
                lh_object_name:
                  fact.lh_object_name || `Entity ${fact.lh_object_uid}`,
                rel_type_uid: fact.rel_type_uid,
                rel_type_name:
                  fact.rel_type_name || `Relation ${fact.rel_type_uid}`,
                rh_object_uid: fact.rh_object_uid,
                rh_object_name:
                  fact.rh_object_name || `Entity ${fact.rh_object_uid}`,
                collection_uid: fact.collection_uid,
                collection_name: fact.collection_name,
              }))}
              sortable={true}
              filterable={true}
              onFactClick={(factUid) => {
                console.log("Navigate to related fact:", factUid);
                // TODO: Implement fact navigation
              }}
              pageSize={10}
            />
          ) : (
            <Typography
              variant="body2"
              sx={{ fontStyle: "italic", opacity: 0.7 }}
            >
              No related facts found.
            </Typography>
          )}
        </Box>
      </Stack>
    </PanelChrome>
  );
};

export default FactPanel;
