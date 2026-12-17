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
  Chip,
  Stack,
  Button,
} from "@mui/material";
import {
  ExpandMore as ExpandMoreIcon,
  ExpandLess as ExpandLessIcon,
  Code as CodeIcon,
  PlayArrow as PlayArrowIcon,
} from "@mui/icons-material";
import type { MethodInfo } from "@relica/websocket-contracts";
import { InvokeMethodForm } from "./InvokeMethodForm";
import type { Uid } from "@relica/types";

export interface MethodListItemProps {
  method: MethodInfo;
  entityUid: Uid;
}

const cellSx = {
  color: "rgba(255,255,255,0.7)",
  fontSize: "0.65rem",
  fontWeight: 600,
  py: 0.5,
  borderColor: "rgba(255,255,255,0.1)",
};

const bodyCellSx = {
  fontSize: "0.65rem",
  py: 0.5,
  borderColor: "rgba(255,255,255,0.05)",
};

export const MethodListItem: React.FC<MethodListItemProps> = ({
  method,
  entityUid,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [invokeOpen, setInvokeOpen] = useState(false);

  const { name, params, returns, description, inherited } = method;

  const paramSummary =
    params.length === 0
      ? "no params"
      : `${params.length} param${params.length > 1 ? "s" : ""}: ${params.map((p) => p.name).join(", ")}`;

  return (
    <Box
      sx={{
        backgroundColor: "rgba(0,0,0,0.15)",
        borderRadius: 1,
        border: "1px solid rgba(255,255,255,0.06)",
        overflow: "hidden",
      }}
    >
      {/* Clickable header */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1,
          px: 1.5,
          py: 1,
          cursor: "pointer",
          "&:hover": { backgroundColor: "rgba(255,255,255,0.03)" },
        }}
        onClick={() => setExpanded(!expanded)}
      >
        <CodeIcon sx={{ fontSize: "0.9rem", color: "#81C784" }} />
        <Typography
          sx={{
            fontFamily: "monospace",
            fontSize: "0.8rem",
            fontWeight: 600,
            color: "white",
          }}
        >
          {name}
        </Typography>
        <Chip
          label={inherited ? "inherited" : "direct"}
          size="small"
          sx={{
            height: 18,
            fontSize: "0.6rem",
            backgroundColor: inherited
              ? "rgba(255,255,255,0.08)"
              : "rgba(129,199,132,0.15)",
            color: inherited ? "rgba(255,255,255,0.5)" : "#81C784",
          }}
        />
        <Typography
          sx={{
            flex: 1,
            fontSize: "0.65rem",
            color: "rgba(255,255,255,0.4)",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          ({paramSummary})
        </Typography>
        {expanded ? (
          <ExpandLessIcon
            sx={{ fontSize: "1rem", color: "rgba(255,255,255,0.4)" }}
          />
        ) : (
          <ExpandMoreIcon
            sx={{ fontSize: "1rem", color: "rgba(255,255,255,0.4)" }}
          />
        )}
      </Box>

      {/* Expanded details */}
      <Collapse in={expanded}>
        <Box sx={{ px: 1.5, pb: 1.5 }}>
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

            {/* Parameters table */}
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
                        <TableCell sx={cellSx}>Name</TableCell>
                        <TableCell sx={cellSx}>Type</TableCell>
                        <TableCell sx={cellSx}>Required</TableCell>
                        {params.some((p) => p.description) && (
                          <TableCell sx={cellSx}>Description</TableCell>
                        )}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {params.map((p) => (
                        <TableRow key={p.name}>
                          <TableCell
                            sx={{
                              ...bodyCellSx,
                              color: "#CE93D8",
                              fontFamily: "monospace",
                            }}
                          >
                            {p.name}
                          </TableCell>
                          <TableCell
                            sx={{
                              ...bodyCellSx,
                              color: "rgba(255,255,255,0.8)",
                            }}
                          >
                            {p.type}
                          </TableCell>
                          <TableCell sx={bodyCellSx}>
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
                          {params.some((pp) => pp.description) && (
                            <TableCell
                              sx={{
                                ...bodyCellSx,
                                color: "rgba(255,255,255,0.6)",
                                fontSize: "0.6rem",
                              }}
                            >
                              {p.description || "-"}
                            </TableCell>
                          )}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              </Box>
            )}

            {/* Returns table */}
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
                        <TableCell sx={cellSx}>Key</TableCell>
                        <TableCell sx={cellSx}>Description</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {returns.map((r) => (
                        <TableRow key={r.key}>
                          <TableCell
                            sx={{
                              ...bodyCellSx,
                              color: "#90CAF9",
                              fontFamily: "monospace",
                            }}
                          >
                            {r.key}
                          </TableCell>
                          <TableCell
                            sx={{
                              ...bodyCellSx,
                              color: "rgba(255,255,255,0.6)",
                              fontSize: "0.6rem",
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
            {/* Invoke action */}
            <Box>
              <Button
                size="small"
                variant="outlined"
                startIcon={<PlayArrowIcon sx={{ fontSize: "0.8rem" }} />}
                onClick={(e) => {
                  e.stopPropagation();
                  setInvokeOpen(!invokeOpen);
                }}
                sx={{
                  fontSize: "0.65rem",
                  textTransform: "none",
                  borderColor: "rgba(129,199,132,0.3)",
                  color: "#81C784",
                  "&:hover": {
                    borderColor: "#81C784",
                    backgroundColor: "rgba(129,199,132,0.08)",
                  },
                }}
              >
                {invokeOpen ? "Cancel" : "Invoke"}
              </Button>
            </Box>

            {invokeOpen && (
              <InvokeMethodForm
                method={method}
                entityUid={entityUid}
                onClose={() => setInvokeOpen(false)}
              />
            )}
          </Stack>
        </Box>
      </Collapse>
    </Box>
  );
};
