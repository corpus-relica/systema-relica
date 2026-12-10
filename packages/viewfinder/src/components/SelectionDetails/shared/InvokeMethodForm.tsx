import React, { useState, useMemo } from "react";
import {
  Box,
  Typography,
  TextField,
  Button,
  Alert,
  CircularProgress,
  Chip,
  Tooltip,
} from "@mui/material";
import { PlayArrow as PlayArrowIcon } from "@mui/icons-material";
import type { MethodInfo } from "@relica/websocket-contracts";
import { PortalUserActions } from "@relica/websocket-contracts";
import { portalSocket } from "../../../socket";
import { useStores } from "../../../context/RootStoreContext";
import { useInvokeMethod } from "../hooks/useInvokeMethod";
import { isUid, type Uid } from "@relica/types";

export interface InvokeMethodFormProps {
  method: MethodInfo;
  entityUid: Uid;
  onClose: () => void;
}

const extractEntityInfo = (
  v: any,
): {
  uid: Uid;
  name?: string;
  quintType?: string;
  nature?: string;
} | null => {
  if (isUid(v)) return { uid: v };
  if (v && typeof v === "object" && isUid(v.uid)) {
    const rawName = v.model?.name;
    const name =
      rawName && typeof rawName === "object" ? rawName.value : rawName;
    return {
      uid: v.uid,
      name: typeof name === "string" ? name : undefined,
      quintType: v.quintType,
      nature: v.nature,
    };
  }
  return null;
};

const EntityResultChip: React.FC<{
  entity: ReturnType<typeof extractEntityInfo>;
}> = ({ entity }) => {
  const rootStore = useStores();

  if (!entity) return null;

  const label = entity.name
    ? `${entity.name} (${entity.uid})`
    : String(entity.uid);
  const tooltipLines = [
    `UID: ${entity.uid}`,
    entity.name && `Name: ${entity.name}`,
    entity.quintType && `Type: ${entity.quintType}`,
    entity.nature && `Nature: ${entity.nature}`,
    "Click to load in graph",
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <Tooltip
      title={<span style={{ whiteSpace: "pre-line" }}>{tooltipLines}</span>}
      placement="top"
    >
      <Chip
        label={label}
        size="small"
        onClick={(e) => {
          e.stopPropagation();
          const userId = rootStore.authStore.userId;
          const environmentId = rootStore.environmentId;
          portalSocket.send(PortalUserActions.LOAD_SPECIALIZATION_HIERARCHY, {
            uid: entity!.uid,
            userId,
            environmentId,
          });
          portalSocket.send(PortalUserActions.SELECT_ENTITY, {
            userId,
            environmentId,
            uid: entity!.uid,
          });
        }}
        sx={{
          height: 20,
          fontSize: "0.6rem",
          fontFamily: "monospace",
          backgroundColor: "rgba(144,202,249,0.12)",
          color: "#90CAF9",
          cursor: "pointer",
          "&:hover": { backgroundColor: "rgba(144,202,249,0.25)" },
        }}
      />
    </Tooltip>
  );
};

const renderValue = (value: any): React.ReactNode => {
  if (value === null || value === undefined) {
    return (
      <Typography sx={{ fontSize: "0.65rem", color: "rgba(255,255,255,0.4)" }}>
        null
      </Typography>
    );
  }

  const entity = extractEntityInfo(value);
  if (entity) return <EntityResultChip entity={entity} />;

  if (Array.isArray(value)) {
    const entities = value.map(extractEntityInfo);
    const allEntities = entities.every(Boolean);

    if (allEntities && entities.length > 0) {
      return (
        <Box sx={{ display: "flex", gap: 0.5, flexWrap: "wrap" }}>
          {entities.map((e, i) => (
            <EntityResultChip key={i} entity={e} />
          ))}
        </Box>
      );
    }

    return (
      <Typography
        sx={{
          fontSize: "0.65rem",
          color: "rgba(255,255,255,0.8)",
          fontFamily: "monospace",
          wordBreak: "break-all",
        }}
      >
        {JSON.stringify(value)}
      </Typography>
    );
  }

  if (
    typeof value === "object" &&
    value._factUid &&
    value.lh &&
    value.rel &&
    value.rh
  ) {
    return (
      <Box
        sx={{
          fontSize: "0.65rem",
          fontFamily: "monospace",
          display: "flex",
          alignItems: "center",
          gap: 0.5,
          flexWrap: "wrap",
        }}
      >
        <Chip
          label={`${value.lh.name} (${value.lh._uid})`}
          size="small"
          sx={{
            height: 18,
            fontSize: "0.55rem",
            backgroundColor: "rgba(206,147,216,0.12)",
            color: "#CE93D8",
          }}
        />
        <Typography sx={{ fontSize: "0.6rem", color: "rgba(255,255,255,0.5)" }}>
          {value.rel.name}
        </Typography>
        <Chip
          label={`${value.rh.name} (${value.rh._uid})`}
          size="small"
          sx={{
            height: 18,
            fontSize: "0.55rem",
            backgroundColor: "rgba(206,147,216,0.12)",
            color: "#CE93D8",
          }}
        />
        <Typography
          sx={{ fontSize: "0.55rem", color: "rgba(255,255,255,0.3)" }}
        >
          #{value._factUid}
        </Typography>
      </Box>
    );
  }

  if (typeof value === "object") {
    return (
      <Typography
        sx={{
          fontSize: "0.65rem",
          color: "rgba(255,255,255,0.8)",
          fontFamily: "monospace",
          wordBreak: "break-all",
        }}
      >
        {JSON.stringify(value)}
      </Typography>
    );
  }

  return (
    <Typography sx={{ fontSize: "0.65rem", color: "rgba(255,255,255,0.8)" }}>
      {String(value)}
    </Typography>
  );
};

export const InvokeMethodForm: React.FC<InvokeMethodFormProps> = ({
  method,
  entityUid,
  onClose,
}) => {
  const { mutate, isPending, data, error, reset } = useInvokeMethod();

  const initialValues = useMemo(() => {
    const values: Record<string, string> = {};
    for (const p of method.params) {
      values[p.name] =
        p.name === "entityUid" || p.name === "kindUid" ? String(entityUid) : "";
    }
    return values;
  }, [method.params, entityUid]);

  const [formValues, setFormValues] =
    useState<Record<string, string>>(initialValues);

  const handleChange = (paramName: string, value: string) => {
    setFormValues((prev) => ({ ...prev, [paramName]: value }));
    if (data || error) reset();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const params: Record<string, unknown> = {};
    for (const p of method.params) {
      const raw = formValues[p.name]?.trim();
      if (!raw) {
        if (p.required) return;
        continue;
      }
      // As typed (#33): Archivist refuses a UID sent as a JSON number, and
      // reads a number from its text (3.40 is not 3.4).
      params[p.name] = raw;
    }

    mutate({ entityUid, methodName: method.name, params });
  };

  const hasRequiredEmpty = method.params.some(
    (p) => p.required && !formValues[p.name]?.trim(),
  );

  return (
    <Box
      component="form"
      onSubmit={handleSubmit}
      sx={{
        mt: 1,
        p: 1.5,
        backgroundColor: "rgba(0,0,0,0.25)",
        borderRadius: 1,
        border: "1px solid rgba(129,199,132,0.15)",
      }}
    >
      <Typography
        sx={{ fontSize: "0.7rem", fontWeight: 600, mb: 1, color: "#81C784" }}
      >
        Invoke {method.name}
      </Typography>

      {/* Parameter fields */}
      {method.params.map((p) => (
        <Box key={p.name} sx={{ mb: 1 }}>
          <TextField
            size="small"
            fullWidth
            label={
              <Box
                component="span"
                sx={{ display: "flex", alignItems: "center", gap: 0.5 }}
              >
                <span>{p.name}</span>
                {!p.required && (
                  <Chip
                    label="optional"
                    size="small"
                    sx={{
                      height: 14,
                      fontSize: "0.55rem",
                      backgroundColor: "rgba(255,255,255,0.08)",
                      color: "rgba(255,255,255,0.4)",
                    }}
                  />
                )}
              </Box>
            }
            value={formValues[p.name] || ""}
            onChange={(e) => handleChange(p.name, e.target.value)}
            placeholder={p.type === "uid" ? "Entity UID" : p.type}
            inputProps={
              p.type === "uid"
                ? { inputMode: "numeric" as const, pattern: "[0-9]*" }
                : undefined
            }
            sx={{
              "& .MuiInputBase-root": {
                fontSize: "0.75rem",
                color: "white",
                backgroundColor: "rgba(0,0,0,0.2)",
              },
              "& .MuiInputLabel-root": {
                fontSize: "0.7rem",
                color: "rgba(255,255,255,0.5)",
              },
              "& .MuiOutlinedInput-notchedOutline": {
                borderColor: "rgba(255,255,255,0.1)",
              },
            }}
          />
        </Box>
      ))}

      {/* Submit / Cancel */}
      <Box sx={{ display: "flex", gap: 1, mt: 1.5 }}>
        <Button
          type="submit"
          size="small"
          variant="contained"
          disabled={isPending || hasRequiredEmpty}
          startIcon={
            isPending ? (
              <CircularProgress size={12} color="inherit" />
            ) : (
              <PlayArrowIcon sx={{ fontSize: "0.9rem" }} />
            )
          }
          sx={{
            fontSize: "0.65rem",
            textTransform: "none",
            backgroundColor: "#2E7D32",
            "&:hover": { backgroundColor: "#388E3C" },
          }}
        >
          {isPending ? "Invoking..." : "Run"}
        </Button>
        <Button
          size="small"
          variant="text"
          onClick={onClose}
          sx={{
            fontSize: "0.65rem",
            textTransform: "none",
            color: "rgba(255,255,255,0.5)",
          }}
        >
          Cancel
        </Button>
      </Box>

      {/* Error display */}
      {error && (
        <Alert
          severity="error"
          sx={{
            mt: 1.5,
            fontSize: "0.7rem",
            "& .MuiAlert-icon": { fontSize: "1rem" },
          }}
        >
          {error.message}
        </Alert>
      )}

      {/* Result display */}
      {data && (
        <Box sx={{ mt: 1.5 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1 }}>
            <Typography
              sx={{ fontSize: "0.7rem", fontWeight: 600, color: "#81C784" }}
            >
              Success
            </Typography>
            {data.createdFacts && data.createdFacts.length > 0 && (
              <Chip
                label={`${data.createdFacts.length} fact${data.createdFacts.length > 1 ? "s" : ""} created`}
                size="small"
                sx={{
                  height: 18,
                  fontSize: "0.6rem",
                  backgroundColor: "rgba(129,199,132,0.2)",
                  color: "#81C784",
                }}
              />
            )}
            {data.deletedFacts && data.deletedFacts.length > 0 && (
              <Chip
                label={`${data.deletedFacts.length} deleted`}
                size="small"
                sx={{
                  height: 18,
                  fontSize: "0.6rem",
                  backgroundColor: "rgba(244,67,54,0.2)",
                  color: "#EF5350",
                }}
              />
            )}
          </Box>

          {/* returnMap results */}
          {data.returnMap && Object.keys(data.returnMap).length > 0 && (
            <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
              {Object.entries(data.returnMap).map(([key, value]) => (
                <Box key={key}>
                  <Typography
                    sx={{
                      fontSize: "0.6rem",
                      fontWeight: 600,
                      color: "#90CAF9",
                      fontFamily: "monospace",
                      mb: 0.5,
                    }}
                  >
                    {key}
                    {Array.isArray(value) && (
                      <Typography
                        component="span"
                        sx={{
                          fontSize: "0.6rem",
                          color: "rgba(255,255,255,0.4)",
                          ml: 0.5,
                        }}
                      >
                        ({value.length})
                      </Typography>
                    )}
                  </Typography>
                  {renderValue(value)}
                </Box>
              ))}
            </Box>
          )}
        </Box>
      )}
    </Box>
  );
};
