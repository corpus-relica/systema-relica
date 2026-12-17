import { Box, Button, IconButton, Stack, TextField } from "@mui/material";
import {
  Add as AddIcon,
  Delete as DeleteIcon,
  Psychology,
} from "@mui/icons-material";
import { PickField, Section, picked, rowSx } from "./FormParts";
import { AspectValueFields } from "./AspectValueFields";
import { INFORMATION_AND_ROLES, PickerOptions } from "../pickerSettings";
import type { AspectRowFormValues } from "../payloads/aspectRows";
import { emptyAspectRow, rekindedAspectRow } from "../payloads/aspectRows";
import { ASPECT, type Uid } from "@relica/types";

const replaced = <T,>(list: T[], index: number, item: T) =>
  list.map((x, i) => (i === index ? item : x));
const without = <T,>(list: T[], index: number) =>
  list.filter((_, i) => i !== index);

/**
 * The Aspects section of an individual form (Individual Physical Object
 * #1117, Individual State #1120): each row is a new aspect the form's
 * individual has, with its kind (aspects minus information and roles,
 * without values), its name ("<owner>-<kind>" until edited) and its value.
 */
export const AspectRows = ({
  rows,
  ownerName,
  onChange,
  handleOpen,
  description,
  namePlaceholder,
}: {
  rows: AspectRowFormValues[];
  /** The individual's name, for the suggested aspect names. */
  ownerName: string;
  onChange: (rows: AspectRowFormValues[]) => void;
  handleOpen: (
    key: string,
    setFieldValue: any,
    filter?: Uid | null,
    textFilter?: string,
    options?: PickerOptions,
  ) => void;
  description: string;
  namePlaceholder: string;
}) => (
  <Section
    icon={Psychology}
    title="Aspects"
    description={description}
    count={rows.length}
  >
    <Stack spacing={1}>
      {rows.map((row, i) => (
        <Box key={i} sx={rowSx}>
          <Stack spacing={1}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <PickField
                uid={row.kind}
                name={row.kindName}
                placeholder="Pick the kind of aspect (e.g. colour, mass)"
                onSearch={() =>
                  handleOpen(
                    `aspect_${i}`,
                    (_key: string, result: any) => {
                      const kind = picked(result);
                      if (kind)
                        onChange(
                          replaced(
                            rows,
                            i,
                            rekindedAspectRow(row, ownerName, kind),
                          ),
                        );
                    },
                    ASPECT,
                    "",
                    { exclude: INFORMATION_AND_ROLES, withoutValues: true },
                  )
                }
              />
              <IconButton
                size="small"
                onClick={() => onChange(without(rows, i))}
              >
                <DeleteIcon fontSize="small" />
              </IconButton>
            </Box>
            <TextField
              size="small"
              fullWidth
              label="Name of the aspect"
              value={row.name}
              onChange={(e) =>
                onChange(replaced(rows, i, { ...row, name: e.target.value }))
              }
              placeholder={namePlaceholder}
            />
            <AspectValueFields
              kind={row.kind}
              kindName={row.kindName}
              value={row.value}
              onChange={(value) =>
                onChange(replaced(rows, i, { ...row, value }))
              }
              handleOpen={handleOpen}
            />
          </Stack>
        </Box>
      ))}
    </Stack>
    <Button
      size="small"
      startIcon={<AddIcon />}
      onClick={() => onChange([...rows, emptyAspectRow()])}
    >
      Add an aspect
    </Button>
  </Section>
);
