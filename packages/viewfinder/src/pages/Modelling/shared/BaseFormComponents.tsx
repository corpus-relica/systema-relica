import React from "react";
import {
  TextField,
  Box,
  IconButton,
  Typography,
  Grid,
  Stack,
  Button,
  Paper,
} from "@mui/material";
import {
  Search as SearchIcon,
  Add as AddIcon,
  Delete as DeleteIcon,
} from "@mui/icons-material";
import { FieldArray } from "formik";
import type { Uid } from "@relica/types";

/**
 * Shared form components for semantic modeling
 * These components are reused across all kind/individual forms
 */

interface EntitySelectorProps {
  uid: Uid | null;
  name: string;
  label: string;
  onSearch: () => void;
  disabled?: boolean;
  required?: boolean;
  helperText?: string;
}

export const EntitySelector: React.FC<EntitySelectorProps> = ({
  uid,
  name,
  label,
  onSearch,
  disabled = false,
  required = false,
  helperText,
}) => (
  <Box>
    <Typography variant="subtitle2" gutterBottom>
      {label} {required && <span style={{ color: "red" }}>*</span>}
    </Typography>
    <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
      <TextField
        size="small"
        value={uid || ""}
        placeholder="UID"
        sx={{ width: "120px" }}
        disabled={disabled}
      />
      <TextField
        size="small"
        value={name || ""}
        placeholder={`Select ${label.toLowerCase()}`}
        sx={{ flexGrow: 1 }}
        disabled={disabled}
      />
      <IconButton
        onClick={onSearch}
        disabled={disabled}
        sx={{
          border: 1,
          borderColor: "divider",
          "&:hover": { borderColor: "primary.main" },
        }}
      >
        <SearchIcon />
      </IconButton>
    </Box>
    {helperText && (
      <Typography
        variant="caption"
        color="text.secondary"
        display="block"
        sx={{ mt: 0.5 }}
      >
        {helperText}
      </Typography>
    )}
  </Box>
);

interface AlternativeNamesProps {
  values: any;
  setFieldValue: (field: string, value: any) => void;
  onUpdate?: (updatedValues: any) => void;
  /** Inverse phrases belong to relations; false hides them (#1111). */
  inverses?: boolean;
}

export const AlternativeNamesSection: React.FC<AlternativeNamesProps> = ({
  values,
  setFieldValue,
  onUpdate,
  inverses = true,
}) => (
  <Paper sx={{ p: 3 }}>
    <Typography variant="h6" gutterBottom>
      Alternative Names
    </Typography>
    <Grid container spacing={3}>
      {/* Synonyms */}
      <Grid item xs={12} sm={6} md={inverses ? 3 : 4}>
        <Typography variant="subtitle2" gutterBottom>
          Synonyms
        </Typography>
        <FieldArray name="synonyms">
          {({ push, remove }) => (
            <Box>
              <Stack spacing={1} sx={{ mb: 2 }}>
                {(values.synonyms || []).map(
                  (synonym: string, index: number) => (
                    <Box key={index} sx={{ display: "flex", gap: 1 }}>
                      <TextField
                        size="small"
                        value={synonym}
                        onChange={(e) => {
                          const newSynonyms = [...(values.synonyms || [])];
                          newSynonyms[index] = e.target.value;
                          setFieldValue("synonyms", newSynonyms);
                          onUpdate?.({ ...values, synonyms: newSynonyms });
                        }}
                        placeholder="Enter synonym"
                        fullWidth
                      />
                      <IconButton
                        size="small"
                        onClick={() => {
                          const updated = (values.synonyms || []).filter(
                            (_: any, i: number) => i !== index,
                          );
                          remove(index);
                          onUpdate?.({ ...values, synonyms: updated });
                        }}
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </Box>
                  ),
                )}
              </Stack>
              <Button
                size="small"
                startIcon={<AddIcon />}
                onClick={() => push("")}
                variant="outlined"
              >
                Add Synonym
              </Button>
            </Box>
          )}
        </FieldArray>
      </Grid>

      {/* Abbreviations */}
      <Grid item xs={12} sm={6} md={inverses ? 3 : 4}>
        <Typography variant="subtitle2" gutterBottom>
          Abbreviations
        </Typography>
        <FieldArray name="abbreviations">
          {({ push, remove }) => (
            <Box>
              <Stack spacing={1} sx={{ mb: 2 }}>
                {(values.abbreviations || []).map(
                  (abbrev: string, index: number) => (
                    <Box key={index} sx={{ display: "flex", gap: 1 }}>
                      <TextField
                        size="small"
                        value={abbrev}
                        onChange={(e) => {
                          const newAbbrevs = [...(values.abbreviations || [])];
                          newAbbrevs[index] = e.target.value;
                          setFieldValue("abbreviations", newAbbrevs);
                          onUpdate?.({ ...values, abbreviations: newAbbrevs });
                        }}
                        placeholder="Enter abbreviation"
                        fullWidth
                      />
                      <IconButton
                        size="small"
                        onClick={() => {
                          const updated = (values.abbreviations || []).filter(
                            (_: any, i: number) => i !== index,
                          );
                          remove(index);
                          onUpdate?.({ ...values, abbreviations: updated });
                        }}
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </Box>
                  ),
                )}
              </Stack>
              <Button
                size="small"
                startIcon={<AddIcon />}
                onClick={() => push("")}
                variant="outlined"
              >
                Add Abbreviation
              </Button>
            </Box>
          )}
        </FieldArray>
      </Grid>

      {/* Codes */}
      <Grid item xs={12} sm={6} md={inverses ? 3 : 4}>
        <Typography variant="subtitle2" gutterBottom>
          Codes
        </Typography>
        <FieldArray name="codes">
          {({ push, remove }) => (
            <Box>
              <Stack spacing={1} sx={{ mb: 2 }}>
                {(values.codes || []).map((code: string, index: number) => (
                  <Box key={index} sx={{ display: "flex", gap: 1 }}>
                    <TextField
                      size="small"
                      value={code}
                      onChange={(e) => {
                        const newCodes = [...(values.codes || [])];
                        newCodes[index] = e.target.value;
                        setFieldValue("codes", newCodes);
                        onUpdate?.({ ...values, codes: newCodes });
                      }}
                      placeholder="Enter code"
                      fullWidth
                    />
                    <IconButton
                      size="small"
                      onClick={() => {
                        const updated = (values.codes || []).filter(
                          (_: any, i: number) => i !== index,
                        );
                        remove(index);
                        onUpdate?.({ ...values, codes: updated });
                      }}
                    >
                      <DeleteIcon fontSize="small" />
                    </IconButton>
                  </Box>
                ))}
              </Stack>
              <Button
                size="small"
                startIcon={<AddIcon />}
                onClick={() => push("")}
                variant="outlined"
              >
                Add Code
              </Button>
            </Box>
          )}
        </FieldArray>
      </Grid>

      {/* Inverses */}
      {inverses && (
        <Grid item xs={12} sm={6} md={3}>
          <Typography variant="subtitle2" gutterBottom>
            Inverses
          </Typography>
          <FieldArray name="inverses">
            {({ push, remove }) => (
              <Box>
                <Stack spacing={1} sx={{ mb: 2 }}>
                  {(values.inverses || []).map(
                    (inverse: string, index: number) => (
                      <Box key={index} sx={{ display: "flex", gap: 1 }}>
                        <TextField
                          size="small"
                          value={inverse}
                          onChange={(e) => {
                            const newInverses = [...(values.inverses || [])];
                            newInverses[index] = e.target.value;
                            setFieldValue("inverses", newInverses);
                            onUpdate?.({ ...values, inverses: newInverses });
                          }}
                          placeholder="Enter inverse"
                          fullWidth
                        />
                        <IconButton
                          size="small"
                          onClick={() => {
                            const updated = (values.inverses || []).filter(
                              (_: any, i: number) => i !== index,
                            );
                            remove(index);
                            onUpdate?.({ ...values, inverses: updated });
                          }}
                        >
                          <DeleteIcon fontSize="small" />
                        </IconButton>
                      </Box>
                    ),
                  )}
                </Stack>
                <Button
                  size="small"
                  startIcon={<AddIcon />}
                  onClick={() => push("")}
                  variant="outlined"
                >
                  Add Inverse
                </Button>
              </Box>
            )}
          </FieldArray>
        </Grid>
      )}
    </Grid>
  </Paper>
);

interface MultiEntitySelectorProps {
  items: any[];
  fieldName: string;
  label: string;
  setFieldValue: (field: string, value: any) => void;
  onSearch: (index: number) => void;
  onAdd: () => void;
  onRemove: (index: number) => void;
  itemLabel?: (item: any, index: number) => string;
  compact?: boolean;
}

// Re-export TupleSelector for convenience
export { TupleSelector } from "./TupleSelector";

export const MultiEntitySelector: React.FC<MultiEntitySelectorProps> = ({
  items,
  fieldName,
  label,
  setFieldValue,
  onSearch,
  onAdd,
  onRemove,
  itemLabel = (_, index) => `${label} ${index + 1}`,
  compact = false,
}) => {
  if (compact) {
    // Compact mode for better space utilization
    return (
      <Box>
        <Stack spacing={1}>
          {items.map((item, index) => (
            <Box
              key={index}
              sx={{
                display: "flex",
                alignItems: "center",
                gap: 1,
                p: 0.5,
                borderRadius: 1,
                bgcolor: "background.paper",
                border: "1px solid",
                borderColor: "divider",
                "&:hover": {
                  borderColor: "primary.main",
                  bgcolor: "action.hover",
                },
              }}
            >
              <Typography
                variant="caption"
                sx={{
                  minWidth: 50,
                  color: "text.secondary",
                  fontFamily: "monospace",
                }}
              >
                {item.uid || "---"}
              </Typography>
              <Typography
                variant="body2"
                sx={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}
              >
                {item.name || "Not selected"}
              </Typography>
              <IconButton
                size="small"
                onClick={() => onSearch(index)}
                sx={{ p: 0.5 }}
              >
                <SearchIcon fontSize="small" />
              </IconButton>
              <IconButton
                size="small"
                onClick={() => onRemove(index)}
                sx={{ p: 0.5 }}
              >
                <DeleteIcon fontSize="small" />
              </IconButton>
            </Box>
          ))}
          <Button
            size="small"
            startIcon={<AddIcon />}
            onClick={onAdd}
            variant="text"
            sx={{ justifyContent: "flex-start" }}
          >
            Add
          </Button>
        </Stack>
      </Box>
    );
  }

  // Original full-size mode
  return (
    <Box>
      <Typography variant="h6" gutterBottom>
        {label}
      </Typography>
      <Stack spacing={2}>
        {items.map((item, index) => (
          <Paper key={index} sx={{ p: 2 }}>
            <Box
              sx={{ display: "flex", justifyContent: "space-between", mb: 2 }}
            >
              <Typography variant="subtitle2">
                {itemLabel(item, index)}
              </Typography>
              <IconButton size="small" onClick={() => onRemove(index)}>
                <DeleteIcon />
              </IconButton>
            </Box>
            <EntitySelector
              uid={item.uid}
              name={item.name}
              label=""
              onSearch={() => onSearch(index)}
            />
          </Paper>
        ))}
        <Button startIcon={<AddIcon />} onClick={onAdd} variant="outlined">
          Add {label}
        </Button>
      </Stack>
    </Box>
  );
};
