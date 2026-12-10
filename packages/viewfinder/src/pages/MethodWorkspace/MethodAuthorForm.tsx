import React, { useState, useEffect } from "react";
import {
  Box,
  TextField,
  Button,
  Typography,
  RadioGroup,
  FormControlLabel,
  Radio,
  Alert,
  CircularProgress,
  IconButton,
  Chip,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Checkbox,
  FormControl,
  FormLabel,
} from "@mui/material";
import {
  Save as SaveIcon,
  Add as AddIcon,
  Delete as DeleteIcon,
  Search as SearchIcon,
  Lock as LockIcon,
  HelpOutline as HelpIcon,
  FactCheck as CheckIcon,
} from "@mui/icons-material";
import CodeMirror from "@uiw/react-codemirror";
import { javascript } from "@codemirror/lang-javascript";
import type {
  MethodDefinitionRecord,
  ParamDef,
  MethodReturnEntry,
} from "@relica/websocket-contracts";
import {
  useDefineMethod,
  usePreviewDefineMethod,
  usePreviewUpdateMethod,
  useUpdateMethod,
} from "./hooks";
import { bodyKey, Checked, nextStep, outcomeNote } from "./authoring";
import { KindPickerDialog } from "../../components/KindPickerDialog";
import { DslReferenceDialog } from "./DslReferenceDialog";
import {
  BORDER_MEDIUM,
  SURFACE_TABLE_ROW,
  TEXT_DISABLED,
  TEXT_MUTED,
} from "../../tokens";
import type { Uid } from "@relica/types";

export interface MethodAuthorFormProps {
  initialValues?: MethodDefinitionRecord;
  onSuccess: () => void;
  onCancel: () => void;
  onFormChange?: (state: { dsl: string; params: ParamDef[] }) => void;
  /**
   * Whether the viewer may save methods: only admins may (#1326, Portal's
   * method controller and Archivist's method handlers). When false the form
   * is read-only, like a system method's.
   */
  canAuthor?: boolean;
}

const emptyParam = (): ParamDef => ({ name: "", type: "uid", required: true });
const emptyReturn = (): MethodReturnEntry => ({ key: "" });

export const MethodAuthorForm: React.FC<MethodAuthorFormProps> = ({
  initialValues,
  onSuccess,
  onCancel,
  onFormChange,
  canAuthor = true,
}) => {
  const isEdit = !!initialValues;
  const isSystem = initialValues?.isSystem ?? false;
  const readOnly = isSystem || !canAuthor;

  const [name, setName] = useState(initialValues?.name ?? "");
  const [kindUid, setKindUid] = useState<Uid | null>(
    initialValues?.kindUid ?? null,
  );
  const [kindName, setKindName] = useState(initialValues?.kindName ?? "");
  const [wiringType, setWiringType] = useState<"instance" | "static">(
    initialValues?.wiringType ?? "instance",
  );
  const [description, setDescription] = useState(
    initialValues?.description ?? "",
  );
  const [dsl, setDsl] = useState(initialValues?.dsl ?? "");
  const [params, setParams] = useState<ParamDef[]>(
    initialValues?.params?.length ? [...initialValues.params] : [emptyParam()],
  );
  const [returns, setReturns] = useState<MethodReturnEntry[]>(
    initialValues?.returns?.length ? [...initialValues.returns] : [],
  );
  const [kindPickerOpen, setKindPickerOpen] = useState(false);
  const [dslHelpOpen, setDslHelpOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorReasons, setErrorReasons] = useState<string[]>([]);
  const [warning, setWarning] = useState<string | null>(null);
  // The last check (#1327): Save writes only what passed it.
  const [checked, setChecked] = useState<Checked | null>(null);

  const previewDefine = usePreviewDefineMethod();
  const previewUpdate = usePreviewUpdateMethod();
  const defineMutation = useDefineMethod();
  const updateMutation = useUpdateMethod();
  const isPending =
    previewDefine.isPending ||
    previewUpdate.isPending ||
    defineMutation.isPending ||
    updateMutation.isPending;

  useEffect(() => {
    if (initialValues) {
      setName(initialValues.name);
      setKindUid(initialValues.kindUid);
      setKindName(initialValues.kindName);
      setWiringType(initialValues.wiringType);
      setDescription(initialValues.description ?? "");
      setDsl(initialValues.dsl);
      setParams(
        initialValues.params?.length
          ? [...initialValues.params]
          : [emptyParam()],
      );
      setReturns(
        initialValues.returns?.length ? [...initialValues.returns] : [],
      );
      setError(null);
      setErrorReasons([]);
      setWarning(null);
      setChecked(null);
    }
  }, [initialValues?.entityUid]);

  useEffect(() => {
    onFormChange?.({ dsl, params });
  }, [dsl, params, onFormChange]);

  const cleanParams = params.filter((p) => p.name.trim());
  const cleanReturns = returns.filter((r) => r.key.trim());
  const updates = {
    dsl,
    params: cleanParams,
    returns: cleanReturns.length > 0 ? cleanReturns : undefined,
    description: description || undefined,
  };
  const definition = {
    name: name.trim(),
    // Sent only once a kind is picked: handleSubmit stops before then.
    kindUid: kindUid ?? "",
    ...updates,
    isStatic: wiringType === "static",
  };
  const body = bodyKey(isEdit ? updates : definition);
  const step = nextStep(checked, body);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrorReasons([]);
    setWarning(null);
    if (!isEdit && (!name.trim() || !kindUid || !dsl.trim())) return;

    try {
      if (step !== "save") {
        const preview = isEdit
          ? await previewUpdate.mutateAsync({
              uid: initialValues!.entityUid,
              ...updates,
            })
          : await previewDefine.mutateAsync(definition);
        setChecked({ body, preview });
        return;
      }
      const key = checked!.preview.key!;
      const result = isEdit
        ? await updateMutation.mutateAsync({
            uid: initialValues!.entityUid,
            ...updates,
            key,
          })
        : await defineMutation.mutateAsync({ ...definition, key });
      setChecked(null);
      const note = outcomeNote(result);
      if (note.severity === "success") {
        onSuccess();
      } else if (note.severity === "warning") {
        setWarning(note.text);
      } else {
        setError(note.text);
        setErrorReasons(note.reasons);
      }
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ?? err?.message ?? "Operation failed";
      setError(msg);
    }
  };

  const updateParam = (idx: number, field: keyof ParamDef, value: any) => {
    setParams((prev) =>
      prev.map((p, i) => (i === idx ? { ...p, [field]: value } : p)),
    );
  };

  const updateReturn = (
    idx: number,
    field: keyof MethodReturnEntry,
    value: string,
  ) => {
    setReturns((prev) =>
      prev.map((r, i) => (i === idx ? { ...r, [field]: value } : r)),
    );
  };

  const canSubmit =
    !readOnly &&
    !isPending &&
    (isEdit || (name.trim() && kindUid && dsl.trim()));

  return (
    <Box
      component="form"
      onSubmit={handleSubmit}
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: 2,
        height: "100%",
        overflow: "auto",
        p: 2,
      }}
    >
      {/* Header */}
      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <Typography variant="h6" sx={{ fontSize: "1rem", fontWeight: 600 }}>
          {isSystem
            ? "View System Method"
            : readOnly
              ? "View Method"
              : isEdit
                ? "Edit Method"
                : "Create Method"}
        </Typography>
        {readOnly && (
          <Chip
            icon={<LockIcon sx={{ fontSize: "0.8rem" }} />}
            label={
              isSystem
                ? "System (read-only)"
                : "Read-only: only admins edit methods"
            }
            size="small"
            color="warning"
            sx={{ height: 22, fontSize: "0.7rem" }}
          />
        )}
      </Box>

      {/* Name */}
      <TextField
        label="Method Name"
        size="small"
        value={name}
        onChange={(e) => setName(e.target.value)}
        disabled={isEdit || readOnly}
        required={!isEdit}
        fullWidth
      />

      {/* Target Kind */}
      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <TextField
          label="Target Kind"
          size="small"
          value={
            kindName
              ? `${kindName} (${kindUid})`
              : kindUid
                ? String(kindUid)
                : ""
          }
          disabled
          fullWidth
          InputProps={{
            endAdornment: !isEdit && !readOnly && (
              <IconButton size="small" onClick={() => setKindPickerOpen(true)}>
                <SearchIcon sx={{ fontSize: "1rem" }} />
              </IconButton>
            ),
          }}
        />
      </Box>

      {/* Wiring Type */}
      <FormControl disabled={isEdit || readOnly} size="small">
        <FormLabel sx={{ fontSize: "0.8rem" }}>Wiring Type</FormLabel>
        <RadioGroup
          row
          value={wiringType}
          onChange={(e) =>
            setWiringType(e.target.value as "instance" | "static")
          }
        >
          <FormControlLabel
            value="instance"
            control={<Radio size="small" />}
            label={
              <Typography sx={{ fontSize: "0.8rem" }}>
                Instance (2069)
              </Typography>
            }
          />
          <FormControlLabel
            value="static"
            control={<Radio size="small" />}
            label={
              <Typography sx={{ fontSize: "0.8rem" }}>Static (1727)</Typography>
            }
          />
        </RadioGroup>
      </FormControl>

      {/* Description */}
      <TextField
        label="Description"
        size="small"
        multiline
        minRows={2}
        maxRows={4}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        disabled={readOnly}
        fullWidth
      />

      {/* DSL Editor */}
      <Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mb: 0.5 }}>
          <Typography sx={{ fontSize: "0.8rem", fontWeight: 600 }}>
            DSL Body
          </Typography>
          <IconButton
            size="small"
            onClick={() => setDslHelpOpen(true)}
            title="DSL Reference"
          >
            <HelpIcon sx={{ fontSize: "0.9rem", color: TEXT_DISABLED }} />
          </IconButton>
        </Box>
        <Box
          sx={{
            border: `1px solid ${BORDER_MEDIUM}`,
            borderRadius: 1,
            overflow: "hidden",
            opacity: readOnly ? 0.7 : 1,
          }}
        >
          <CodeMirror
            value={dsl}
            onChange={(val) => setDsl(val)}
            extensions={[javascript()]}
            editable={!readOnly}
            theme="dark"
            minHeight="150px"
            maxHeight="400px"
            basicSetup={{
              lineNumbers: true,
              foldGutter: false,
              highlightActiveLine: !readOnly,
            }}
          />
        </Box>
      </Box>

      {/* Parameters */}
      <Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.5 }}>
          <Typography sx={{ fontSize: "0.8rem", fontWeight: 600 }}>
            Parameters
          </Typography>
          {!readOnly && (
            <IconButton
              size="small"
              onClick={() => setParams((prev) => [...prev, emptyParam()])}
            >
              <AddIcon sx={{ fontSize: "0.9rem" }} />
            </IconButton>
          )}
        </Box>
        <TableContainer
          sx={{ backgroundColor: SURFACE_TABLE_ROW, borderRadius: 1 }}
        >
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell
                  sx={{ fontSize: "0.7rem", fontWeight: 600, py: 0.5 }}
                >
                  Name
                </TableCell>
                <TableCell
                  sx={{ fontSize: "0.7rem", fontWeight: 600, py: 0.5 }}
                >
                  Type
                </TableCell>
                <TableCell
                  sx={{ fontSize: "0.7rem", fontWeight: 600, py: 0.5 }}
                >
                  Required
                </TableCell>
                <TableCell
                  sx={{ fontSize: "0.7rem", fontWeight: 600, py: 0.5 }}
                >
                  Description
                </TableCell>
                {!readOnly && (
                  <TableCell
                    sx={{
                      fontSize: "0.7rem",
                      fontWeight: 600,
                      py: 0.5,
                      width: 40,
                    }}
                  />
                )}
              </TableRow>
            </TableHead>
            <TableBody>
              {params.map((p, i) => (
                <TableRow key={i}>
                  <TableCell sx={{ py: 0.5 }}>
                    <TextField
                      size="small"
                      value={p.name}
                      onChange={(e) => updateParam(i, "name", e.target.value)}
                      disabled={readOnly}
                      variant="standard"
                      inputProps={{ style: { fontSize: "0.75rem" } }}
                    />
                  </TableCell>
                  <TableCell sx={{ py: 0.5 }}>
                    <TextField
                      size="small"
                      value={p.type}
                      onChange={(e) => updateParam(i, "type", e.target.value)}
                      disabled={readOnly}
                      variant="standard"
                      inputProps={{ style: { fontSize: "0.75rem" } }}
                    />
                  </TableCell>
                  <TableCell sx={{ py: 0.5 }}>
                    <Checkbox
                      size="small"
                      checked={p.required}
                      onChange={(e) =>
                        updateParam(i, "required", e.target.checked)
                      }
                      disabled={readOnly}
                    />
                  </TableCell>
                  <TableCell sx={{ py: 0.5 }}>
                    <TextField
                      size="small"
                      value={p.description ?? ""}
                      onChange={(e) =>
                        updateParam(i, "description", e.target.value)
                      }
                      disabled={readOnly}
                      variant="standard"
                      inputProps={{ style: { fontSize: "0.75rem" } }}
                    />
                  </TableCell>
                  {!readOnly && (
                    <TableCell sx={{ py: 0.5 }}>
                      <IconButton
                        size="small"
                        onClick={() =>
                          setParams((prev) => prev.filter((_, j) => j !== i))
                        }
                      >
                        <DeleteIcon sx={{ fontSize: "0.8rem" }} />
                      </IconButton>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </Box>

      {/* Returns */}
      <Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.5 }}>
          <Typography sx={{ fontSize: "0.8rem", fontWeight: 600 }}>
            Returns
          </Typography>
          {!readOnly && (
            <IconButton
              size="small"
              onClick={() => setReturns((prev) => [...prev, emptyReturn()])}
            >
              <AddIcon sx={{ fontSize: "0.9rem" }} />
            </IconButton>
          )}
        </Box>
        {returns.length > 0 && (
          <TableContainer
            sx={{ backgroundColor: SURFACE_TABLE_ROW, borderRadius: 1 }}
          >
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell
                    sx={{ fontSize: "0.7rem", fontWeight: 600, py: 0.5 }}
                  >
                    Key
                  </TableCell>
                  <TableCell
                    sx={{ fontSize: "0.7rem", fontWeight: 600, py: 0.5 }}
                  >
                    Description
                  </TableCell>
                  {!readOnly && (
                    <TableCell
                      sx={{
                        fontSize: "0.7rem",
                        fontWeight: 600,
                        py: 0.5,
                        width: 40,
                      }}
                    />
                  )}
                </TableRow>
              </TableHead>
              <TableBody>
                {returns.map((r, i) => (
                  <TableRow key={i}>
                    <TableCell sx={{ py: 0.5 }}>
                      <TextField
                        size="small"
                        value={r.key}
                        onChange={(e) => updateReturn(i, "key", e.target.value)}
                        disabled={readOnly}
                        variant="standard"
                        inputProps={{ style: { fontSize: "0.75rem" } }}
                      />
                    </TableCell>
                    <TableCell sx={{ py: 0.5 }}>
                      <TextField
                        size="small"
                        value={r.description ?? ""}
                        onChange={(e) =>
                          updateReturn(i, "description", e.target.value)
                        }
                        disabled={readOnly}
                        variant="standard"
                        inputProps={{ style: { fontSize: "0.75rem" } }}
                      />
                    </TableCell>
                    {!readOnly && (
                      <TableCell sx={{ py: 0.5 }}>
                        <IconButton
                          size="small"
                          onClick={() =>
                            setReturns((prev) => prev.filter((_, j) => j !== i))
                          }
                        >
                          <DeleteIcon sx={{ fontSize: "0.8rem" }} />
                        </IconButton>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
        {returns.length === 0 && (
          <Typography
            sx={{
              fontSize: "0.75rem",
              color: TEXT_DISABLED,
              fontStyle: "italic",
            }}
          >
            No return values defined
          </Typography>
        )}
      </Box>

      {/* The check of what's on screen (#1327) */}
      {!readOnly && checked && checked.body === body && (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
          {checked.preview.reasons.length > 0 ? (
            <Alert severity="error" sx={{ fontSize: "0.8rem" }}>
              Not saved: the checks refuse it.
              <Box component="ul" sx={{ m: 0, pl: 2 }}>
                {checked.preview.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </Box>
            </Alert>
          ) : (
            <Alert severity="success" sx={{ fontSize: "0.8rem" }}>
              The checks pass: {isEdit ? "Update" : "Create"} saves it.
            </Alert>
          )}
          {checked.preview.warnings.length > 0 && (
            <Alert severity="warning" sx={{ fontSize: "0.8rem" }}>
              <Box component="ul" sx={{ m: 0, pl: 2 }}>
                {checked.preview.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </Box>
            </Alert>
          )}
        </Box>
      )}

      {/* Error */}
      {error && (
        <Alert severity="error" sx={{ fontSize: "0.8rem" }}>
          {error}
          {errorReasons.length > 0 && (
            <Box component="ul" sx={{ m: 0, pl: 2 }}>
              {errorReasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </Box>
          )}
        </Alert>
      )}
      {warning && (
        <Alert severity="warning" sx={{ fontSize: "0.8rem" }}>
          {warning}
        </Alert>
      )}

      {/* Actions */}
      {!readOnly && (
        <Box sx={{ display: "flex", gap: 1, pt: 1 }}>
          <Button
            type="submit"
            variant="contained"
            size="small"
            disabled={!canSubmit}
            startIcon={
              isPending ? (
                <CircularProgress size={14} />
              ) : step === "save" ? (
                <SaveIcon />
              ) : (
                <CheckIcon />
              )
            }
            sx={{ textTransform: "none" }}
          >
            {isPending
              ? "Working..."
              : step === "save"
                ? isEdit
                  ? "Update"
                  : "Create"
                : step === "refused"
                  ? "Check again"
                  : "Check"}
          </Button>
          <Button
            variant="text"
            size="small"
            onClick={onCancel}
            sx={{ textTransform: "none", color: TEXT_MUTED }}
          >
            Cancel
          </Button>
        </Box>
      )}

      <KindPickerDialog
        open={kindPickerOpen}
        onClose={() => setKindPickerOpen(false)}
        onSelect={(uid, selectedName) => {
          setKindUid(uid);
          setKindName(selectedName);
        }}
        title="Select Target Kind"
      />

      <DslReferenceDialog
        open={dslHelpOpen}
        onClose={() => setDslHelpOpen(false)}
      />
    </Box>
  );
};
