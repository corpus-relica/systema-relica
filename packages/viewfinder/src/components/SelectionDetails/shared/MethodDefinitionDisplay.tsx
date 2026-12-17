import React, { useState } from "react";
import {
  Box,
  Typography,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Collapse,
  IconButton,
  Chip,
  Stack,
} from "@mui/material";
import {
  ExpandMore as ExpandMoreIcon,
  ExpandLess as ExpandLessIcon,
  Code as CodeIcon,
} from "@mui/icons-material";
import { panelStyles } from "./styles";
import { UIDChip } from "./UIDChip";
import type { Uid } from "@relica/types";

interface ParamDef {
  name: string;
  type: string;
  required: boolean;
  description?: string;
}

interface ReturnEntry {
  key: string;
  description?: string;
}

export interface MethodDefinitionDisplayProps {
  name: string;
  factUid: Uid;
  parsedDefinition: {
    dsl: string;
    params: ParamDef[];
    returns?: ReturnEntry[];
    description?: string;
  };
}

export const MethodDefinitionDisplay: React.FC<
  MethodDefinitionDisplayProps
> = ({ name, factUid, parsedDefinition }) => {
  const [dslExpanded, setDslExpanded] = useState(false);
  const { dsl, params, returns, description } = parsedDefinition;

  const dslLines = dsl.split("\n");
  const dslPreview = dslLines[0] + (dslLines.length > 1 ? " ..." : "");

  return (
    <Box sx={panelStyles.section}>
      {/* Header */}
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1 }}>
        <CodeIcon sx={{ fontSize: "1rem", color: "#81C784" }} />
        <Typography
          variant="subtitle2"
          sx={{ fontSize: "0.9rem", fontWeight: 600 }}
        >
          Method Definition
        </Typography>
        <UIDChip uid={factUid} label="Fact" />
      </Box>

      <Stack spacing={1.5}>
        {/* Description */}
        {description && (
          <Typography
            variant="body2"
            sx={{ fontSize: "0.75rem", opacity: 0.85 }}
          >
            {description}
          </Typography>
        )}

        {/* Parameters */}
        {params.length > 0 && (
          <Box>
            <Typography
              variant="body2"
              sx={{ fontSize: "0.7rem", fontWeight: 600, mb: 0.5 }}
            >
              Parameters
            </Typography>
            <TableContainer
              sx={{ backgroundColor: "rgba(0,0,0,0.2)", borderRadius: 1 }}
            >
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell
                      sx={{
                        color: "rgba(255,255,255,0.7)",
                        fontSize: "0.65rem",
                        fontWeight: 600,
                        py: 0.5,
                        borderColor: "rgba(255,255,255,0.1)",
                      }}
                    >
                      Name
                    </TableCell>
                    <TableCell
                      sx={{
                        color: "rgba(255,255,255,0.7)",
                        fontSize: "0.65rem",
                        fontWeight: 600,
                        py: 0.5,
                        borderColor: "rgba(255,255,255,0.1)",
                      }}
                    >
                      Type
                    </TableCell>
                    <TableCell
                      sx={{
                        color: "rgba(255,255,255,0.7)",
                        fontSize: "0.65rem",
                        fontWeight: 600,
                        py: 0.5,
                        borderColor: "rgba(255,255,255,0.1)",
                      }}
                    >
                      Required
                    </TableCell>
                    <TableCell
                      sx={{
                        color: "rgba(255,255,255,0.7)",
                        fontSize: "0.65rem",
                        fontWeight: 600,
                        py: 0.5,
                        borderColor: "rgba(255,255,255,0.1)",
                      }}
                    >
                      Description
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {params.map((p) => (
                    <TableRow key={p.name}>
                      <TableCell
                        sx={{
                          color: "#CE93D8",
                          fontFamily: "monospace",
                          fontSize: "0.65rem",
                          py: 0.5,
                          borderColor: "rgba(255,255,255,0.05)",
                        }}
                      >
                        {p.name}
                      </TableCell>
                      <TableCell
                        sx={{
                          color: "rgba(255,255,255,0.8)",
                          fontSize: "0.65rem",
                          py: 0.5,
                          borderColor: "rgba(255,255,255,0.05)",
                        }}
                      >
                        {p.type}
                      </TableCell>
                      <TableCell
                        sx={{ py: 0.5, borderColor: "rgba(255,255,255,0.05)" }}
                      >
                        <Chip
                          label={p.required ? "yes" : "no"}
                          size="small"
                          sx={{
                            height: 16,
                            fontSize: "0.6rem",
                            backgroundColor: p.required
                              ? "rgba(129,199,132,0.2)"
                              : "rgba(255,255,255,0.1)",
                            color: p.required
                              ? "#81C784"
                              : "rgba(255,255,255,0.5)",
                          }}
                        />
                      </TableCell>
                      <TableCell
                        sx={{
                          color: "rgba(255,255,255,0.6)",
                          fontSize: "0.6rem",
                          py: 0.5,
                          borderColor: "rgba(255,255,255,0.05)",
                        }}
                      >
                        {p.description || "-"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Box>
        )}

        {/* DSL Body */}
        <Box>
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              cursor: "pointer",
              "&:hover": { opacity: 0.8 },
            }}
            onClick={() => setDslExpanded(!dslExpanded)}
          >
            <Typography
              variant="body2"
              sx={{ fontSize: "0.7rem", fontWeight: 600 }}
            >
              DSL
            </Typography>
            <IconButton size="small" sx={{ color: "white", ml: 0.5, p: 0 }}>
              {dslExpanded ? (
                <ExpandLessIcon sx={{ fontSize: "1rem" }} />
              ) : (
                <ExpandMoreIcon sx={{ fontSize: "1rem" }} />
              )}
            </IconButton>
            {!dslExpanded && (
              <Typography
                variant="body2"
                sx={{
                  ml: 1,
                  fontSize: "0.65rem",
                  fontFamily: "monospace",
                  color: "rgba(255,255,255,0.5)",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  flex: 1,
                }}
              >
                {dslPreview}
              </Typography>
            )}
          </Box>
          <Collapse in={dslExpanded}>
            <Box
              sx={{
                mt: 0.5,
                p: 1,
                fontFamily: "monospace",
                fontSize: "0.7rem",
                lineHeight: 1.5,
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
                backgroundColor: "rgba(0,0,0,0.3)",
                borderRadius: 1,
                color: "#E0E0E0",
                maxHeight: 300,
                overflow: "auto",
              }}
            >
              {dsl}
            </Box>
          </Collapse>
        </Box>

        {/* Returns */}
        {returns && returns.length > 0 && (
          <Box>
            <Typography
              variant="body2"
              sx={{ fontSize: "0.7rem", fontWeight: 600, mb: 0.5 }}
            >
              Returns
            </Typography>
            <TableContainer
              sx={{ backgroundColor: "rgba(0,0,0,0.2)", borderRadius: 1 }}
            >
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell
                      sx={{
                        color: "rgba(255,255,255,0.7)",
                        fontSize: "0.65rem",
                        fontWeight: 600,
                        py: 0.5,
                        borderColor: "rgba(255,255,255,0.1)",
                      }}
                    >
                      Key
                    </TableCell>
                    <TableCell
                      sx={{
                        color: "rgba(255,255,255,0.7)",
                        fontSize: "0.65rem",
                        fontWeight: 600,
                        py: 0.5,
                        borderColor: "rgba(255,255,255,0.1)",
                      }}
                    >
                      Description
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {returns.map((r) => (
                    <TableRow key={r.key}>
                      <TableCell
                        sx={{
                          color: "#90CAF9",
                          fontFamily: "monospace",
                          fontSize: "0.65rem",
                          py: 0.5,
                          borderColor: "rgba(255,255,255,0.05)",
                        }}
                      >
                        {r.key}
                      </TableCell>
                      <TableCell
                        sx={{
                          color: "rgba(255,255,255,0.6)",
                          fontSize: "0.6rem",
                          py: 0.5,
                          borderColor: "rgba(255,255,255,0.05)",
                        }}
                      >
                        {r.description || "-"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Box>
        )}
      </Stack>
    </Box>
  );
};
