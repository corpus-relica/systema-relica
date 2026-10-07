import React from "react";
import {
  Box,
  Typography,
  Chip,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
} from "@mui/material";
import {
  SURFACE_TABLE_ROW,
  TEXT_PLACEHOLDER,
  TEXT_MUTED,
  TEXT_SECONDARY,
  STATUS_SUCCESS,
  STATUS_SUCCESS_BG,
  STATUS_ERROR,
  STATUS_ERROR_BG,
  STATUS_WARNING,
  STATUS_WARNING_BG,
  STATUS_INFO,
} from "../../tokens";
import type { DryRunValidation } from "@relica/websocket-contracts";

export interface MethodResultViewProps {
  /** Heading for the created-facts table ("Would Create" / "Created") */
  createTitle: string;
  /** Empty-state text when no facts were created */
  createEmptyText: string;
  facts: Record<string, unknown>[];
  /** Heading for the deleted-facts list ("Would Delete" / "Deleted") */
  deleteTitle: string;
  /**
   * Full rows of the deleted facts, rendered like the created ones. A dry
   * run has them (#1046); a committed invoke only reports UIDs, so it passes
   * `deletedFactUids` instead.
   */
  deletedFacts?: Record<string, unknown>[];
  deletedFactUids?: (number | string)[];
  returnMap?: Record<string, unknown>;
  /** A dry run's verdict: what Submit would say about `facts` (#1265). */
  validation?: DryRunValidation;
}

const FactTable: React.FC<{ facts: Record<string, unknown>[] }> = ({
  facts,
}) => (
  <TableContainer sx={{ backgroundColor: SURFACE_TABLE_ROW, borderRadius: 1 }}>
    <Table size="small">
      <TableHead>
        <TableRow>
          <TableCell sx={{ fontSize: "0.65rem", fontWeight: 600, py: 0.5 }}>
            LH
          </TableCell>
          <TableCell sx={{ fontSize: "0.65rem", fontWeight: 600, py: 0.5 }}>
            Rel
          </TableCell>
          <TableCell sx={{ fontSize: "0.65rem", fontWeight: 600, py: 0.5 }}>
            RH
          </TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {facts.map((fact: any, i: number) => (
          <TableRow key={i}>
            <TableCell sx={{ fontSize: "0.65rem", py: 0.5 }}>
              {fact.lh_object_name ?? fact.lh_object_uid}
            </TableCell>
            <TableCell sx={{ fontSize: "0.65rem", py: 0.5 }}>
              {fact.rel_type_name ?? fact.rel_type_uid}
            </TableCell>
            <TableCell sx={{ fontSize: "0.65rem", py: 0.5 }}>
              {fact.rh_object_name ?? fact.rh_object_uid}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  </TableContainer>
);

const nameOrUid = (name: unknown, uid: unknown) =>
  typeof name === "string" && name !== "" ? name : String(uid ?? "?");

/**
 * What Submit (fact:submitBatch) would say about the facts a dry run would
 * write (#1265). Report only: it never blocks Commit.
 */
export const SubmitCheck: React.FC<{ validation: DryRunValidation }> = ({
  validation,
}) => {
  const { valid, checked, validationErrors, message } = validation;
  const failing = new Set(validationErrors.map((e) => e.index)).size;
  const colour = valid ? STATUS_SUCCESS : STATUS_WARNING;
  return (
    <Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.5 }}>
        <Typography sx={{ fontSize: "0.8rem", fontWeight: 600, color: colour }}>
          Submit check
        </Typography>
        <Chip
          label={valid ? "passes" : "would be refused"}
          size="small"
          sx={{
            height: 18,
            fontSize: "0.6rem",
            backgroundColor: valid ? STATUS_SUCCESS_BG : STATUS_WARNING_BG,
            color: colour,
          }}
        />
      </Box>
      <Typography sx={{ fontSize: "0.7rem", color: TEXT_SECONDARY }}>
        {valid
          ? checked === 0
            ? "Nothing to check."
            : `Submit would accept all ${checked} facts.`
          : validationErrors.length > 0
            ? `Submit would refuse ${failing} of ${checked} facts. Shown for information; Commit doesn't check it yet.`
            : message ?? "The check failed."}
      </Typography>
      {validationErrors.length > 0 && (
        <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2 }}>
          {validationErrors.map((error, i) => (
            <Box
              component="li"
              key={i}
              sx={{ fontSize: "0.65rem", color: TEXT_SECONDARY, mb: 0.25 }}
            >
              <Box component="span" sx={{ fontFamily: "monospace" }}>
                {nameOrUid(error.lh_object_name, error.lh_object_uid)} →{" "}
                {nameOrUid(error.rel_type_name, error.rel_type_uid)} →{" "}
                {nameOrUid(error.rh_object_name, error.rh_object_uid)}
              </Box>
              {error.field ? ` (${error.field})` : ""}: {error.message}
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
};

/**
 * Shared result rendering for the Dry Run panel — used for both the dry-run
 * preview ("Would Create") and the committed result ("Created"). Extracted
 * from DryRunPanel so both flows render identically (#977).
 */
export const MethodResultView: React.FC<MethodResultViewProps> = ({
  createTitle,
  createEmptyText,
  facts,
  deleteTitle,
  deletedFacts,
  deletedFactUids = [],
  returnMap,
  validation,
}) => {
  const deletedCount = deletedFacts
    ? deletedFacts.length
    : deletedFactUids.length;
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
      {/* Created facts */}
      <Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.5 }}>
          <Typography
            sx={{ fontSize: "0.8rem", fontWeight: 600, color: STATUS_SUCCESS }}
          >
            {createTitle}
          </Typography>
          <Chip
            label={facts.length}
            size="small"
            sx={{
              height: 18,
              fontSize: "0.6rem",
              backgroundColor: STATUS_SUCCESS_BG,
              color: STATUS_SUCCESS,
            }}
          />
        </Box>
        {facts.length > 0 ? (
          <FactTable facts={facts} />
        ) : (
          <Typography
            sx={{
              fontSize: "0.7rem",
              color: TEXT_PLACEHOLDER,
              fontStyle: "italic",
            }}
          >
            {createEmptyText}
          </Typography>
        )}
      </Box>

      {validation && <SubmitCheck validation={validation} />}

      {/* Deleted facts */}
      {deletedCount > 0 && (
        <Box>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.5 }}>
            <Typography
              sx={{ fontSize: "0.8rem", fontWeight: 600, color: STATUS_ERROR }}
            >
              {deleteTitle}
            </Typography>
            <Chip
              label={deletedCount}
              size="small"
              sx={{
                height: 18,
                fontSize: "0.6rem",
                backgroundColor: STATUS_ERROR_BG,
                color: STATUS_ERROR,
              }}
            />
          </Box>
          {deletedFacts ? (
            <FactTable facts={deletedFacts} />
          ) : (
            <Typography
              sx={{
                fontSize: "0.7rem",
                color: TEXT_MUTED,
                fontFamily: "monospace",
              }}
            >
              {deletedFactUids.join(", ")}
            </Typography>
          )}
        </Box>
      )}

      {/* ReturnMap */}
      {returnMap && Object.keys(returnMap).length > 0 && (
        <Box>
          <Typography
            sx={{
              fontSize: "0.8rem",
              fontWeight: 600,
              color: STATUS_INFO,
              mb: 0.5,
            }}
          >
            Return Map
          </Typography>
          <Box
            sx={{
              fontFamily: "monospace",
              fontSize: "0.7rem",
              color: TEXT_SECONDARY,
            }}
          >
            <pre
              style={{
                margin: 0,
                whiteSpace: "pre-wrap",
                wordBreak: "break-all",
              }}
            >
              {JSON.stringify(returnMap, null, 2)}
            </pre>
          </Box>
        </Box>
      )}
    </Box>
  );
};
