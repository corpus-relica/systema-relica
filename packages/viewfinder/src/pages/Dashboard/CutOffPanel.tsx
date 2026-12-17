import React, { useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Collapse from "@mui/material/Collapse";
import Typography from "@mui/material/Typography";
import type { CutOffBreak } from "@relica/websocket-contracts";
import { ANYTHING, type EntityRef } from "@relica/types";
import { FONT_MONO } from "../../tokens";
import { EntityPickerModal } from "../Modelling/session/EntityPickerModal";
import { STATUS_COLOR } from "./StatusCard";
import AttachDialog from "./AttachDialog";
import { ago, cutOffCounts } from "./format";
import { useCutOff } from "./useDashboardStats";
import type { Uid } from "@relica/types";

/** 730000 "anything": the kind picker lists every kind below it. */

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

const label = (thing: { uid: Uid; name: string | null }) =>
  thing.name ?? `thing ${thing.uid}`;

/** One break: what it is, what hangs below it, and Attach or why not. */
const BreakRow: React.FC<{
  cutOff: CutOffBreak;
  onAttach: (cutOff: CutOffBreak) => void;
}> = ({ cutOff, onAttach }) => (
  <Box
    data-testid={`cut-off-${cutOff.uid}`}
    sx={{ borderTop: 1, borderColor: "divider", py: 1 }}
  >
    <Box sx={{ display: "flex", alignItems: "baseline", gap: 1.5 }}>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>
        {label(cutOff)}
      </Typography>
      <Typography
        variant="caption"
        sx={{ fontFamily: FONT_MONO, color: "text.secondary" }}
      >
        {cutOff.uid}
      </Typography>
      <Typography variant="caption" sx={{ color: "text.secondary", flex: 1 }}>
        {cutOff.shape === "loop"
          ? `a loop with ${cutOff.members.map(label).join(", ") || "kinds you can't see"}`
          : "has no supertype"}
        {cutOff.collection ? ` · ${cutOff.collection.name}` : " · global"}
      </Typography>
      {cutOff.canAttach && (
        <Button
          size="small"
          variant="outlined"
          onClick={() => onAttach(cutOff)}
        >
          Attach…
        </Button>
      )}
    </Box>
    <Typography variant="caption" component="div">
      {`Below it: ${cutOffCounts(cutOff.below, cutOff.hiddenBelow)}`}
      {cutOff.sample.length > 0 &&
        ` (${cutOff.sample.map(label).join(", ")}${
          cutOff.sample.length <
          cutOff.below.kinds + cutOff.below.values + cutOff.below.individuals
            ? ", …"
            : ""
        })`}
    </Typography>
    {cutOff.why && (
      <Typography
        variant="caption"
        component="div"
        sx={{ color: "text.secondary" }}
      >
        {cutOff.why}
      </Typography>
    )}
  </Box>
);

/**
 * Things cut off from "anything" (#1397), by the break their chain stops
 * at, with a way to attach a break under a kind. Asked only while the panel
 * is open or the rootless-kinds card says something is cut off, so a
 * healthy dashboard asks nothing.
 */
const CutOffPanel: React.FC<{ suspected: boolean; now: Date }> = ({
  suspected,
  now,
}) => {
  const [opened, setOpened] = useState(false);
  const [picking, setPicking] = useState<CutOffBreak | null>(null);
  const [attaching, setAttaching] = useState<{
    cutOff: CutOffBreak;
    target: EntityRef;
  } | null>(null);
  const open = opened || suspected;
  const list = useCutOff(open);
  const data = list.data;
  const unlisted = data ? data.total - data.breaks.length : 0;

  return (
    <Box
      data-testid="cut-off-panel"
      sx={{
        border: 1,
        borderColor: "divider",
        borderRadius: 1,
        px: 2,
        py: 1.5,
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
        <Box
          component="span"
          aria-hidden
          sx={{
            width: 7,
            height: 7,
            borderRadius: "50%",
            flexShrink: 0,
            bgcolor:
              STATUS_COLOR[
                !data
                  ? "unavailable"
                  : data.total + data.hidden === 0
                    ? "ok"
                    : "fail"
              ],
          }}
        />
        <Typography
          variant="overline"
          sx={{ color: "text.secondary", flex: 1 }}
        >
          Things cut off from “anything”
        </Typography>
        {list.isFetching && <CircularProgress size={14} />}
        {data && (
          <Typography
            variant="caption"
            sx={{ color: "text.disabled", textAlign: "right" }}
          >
            {`checked ${ago(data.computedAt, now)}`}
          </Typography>
        )}
        {!suspected && (
          <Button size="small" onClick={() => setOpened(!opened)}>
            {opened ? "Hide" : "Check"}
          </Button>
        )}
        {open && (
          <Button
            size="small"
            disabled={list.isFetching}
            onClick={() => list.refetch()}
          >
            Check again
          </Button>
        )}
      </Box>
      <Collapse in={open} unmountOnExit>
        {list.error && (
          <Alert severity="warning" sx={{ mt: 1 }}>
            {`Couldn't list them: ${errorText(list.error)}`}
          </Alert>
        )}
        {data && data.total === 0 && (
          <Typography variant="body2" sx={{ mt: 0.5 }}>
            {data.hidden === 0
              ? "Nothing is cut off: everything reaches “anything”."
              : `Nothing you can see is cut off (${data.hidden} in collections you can't see).`}
          </Typography>
        )}
        {data?.breaks.map((cutOff) => (
          <BreakRow key={cutOff.uid} cutOff={cutOff} onAttach={setPicking} />
        ))}
        {data && (unlisted > 0 || (data.total > 0 && data.hidden > 0)) && (
          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            {unlisted > 0 && `${unlisted} more not listed. `}
            {data.total > 0 &&
              data.hidden > 0 &&
              `${data.hidden} more in collections you can't see.`}
          </Typography>
        )}
      </Collapse>
      <EntityPickerModal
        open={picking !== null}
        constraintUid={ANYTHING}
        picker="kinds"
        onPick={(target) => {
          if (picking) setAttaching({ cutOff: picking, target });
          setPicking(null);
        }}
        onClose={() => setPicking(null)}
      />
      {attaching && (
        <AttachDialog
          cutOff={attaching.cutOff}
          target={attaching.target}
          onPickAgain={() => {
            setPicking(attaching.cutOff);
            setAttaching(null);
          }}
          onClose={() => setAttaching(null)}
        />
      )}
    </Box>
  );
};

export default CutOffPanel;
