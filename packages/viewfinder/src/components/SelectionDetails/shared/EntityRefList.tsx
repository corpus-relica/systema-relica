import React from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { useLoadInGraph } from "./useLoadInGraph";
import type { Uid } from "@relica/types";

/** A thing a model points at, with its name (#1156). */
export interface NamedRef {
  uid: Uid;
  name: string;
}

interface EntityRefListProps {
  title: string;
  refs?: NamedRef[] | null;
  /** How many there are when `refs` holds only the first ones. */
  total?: number;
  /** Text after a name, e.g. a version's status. */
  suffix?: (ref: NamedRef) => React.ReactNode;
  /**
   * Show nothing when there is nothing to list: for relations a thing may
   * not have. Sections every entity of the category has say "None" (#1227).
   */
  hideWhenEmpty?: boolean;
}

const linkStyle: React.CSSProperties = {
  color: "#90CAF9",
  cursor: "pointer",
  textDecoration: "underline",
};

/** A titled list of names; a click loads the thing in the graph. */
export const EntityRefLink: React.FC<{ entity: NamedRef }> = ({ entity }) => {
  const loadInGraph = useLoadInGraph();
  return (
    <span
      style={linkStyle}
      title="Click to load in graph"
      onClick={() => loadInGraph(entity.uid)}
    >
      {entity.name || `Entity ${entity.uid}`}
    </span>
  );
};

export const EntityRefList: React.FC<EntityRefListProps> = ({
  title,
  refs,
  total,
  suffix,
  hideWhenEmpty,
}) => {
  const shown = refs ?? [];
  const more = (total ?? shown.length) - shown.length;
  if (hideWhenEmpty && shown.length === 0 && more <= 0) return null;
  return (
    <Box>
      <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
        {title}
      </Typography>
      {shown.length > 0 ? (
        shown.map((ref) => (
          <Typography key={ref.uid} variant="body2" sx={{ ml: 1 }}>
            <EntityRefLink entity={ref} />
            {suffix?.(ref)}
          </Typography>
        ))
      ) : (
        <Typography
          variant="body2"
          sx={{ ml: 1, fontStyle: "italic", opacity: 0.5 }}
        >
          None
        </Typography>
      )}
      {more > 0 && (
        <Typography
          variant="body2"
          sx={{ ml: 1, fontStyle: "italic", opacity: 0.7 }}
        >
          and {more.toLocaleString("en-US")} more
        </Typography>
      )}
    </Box>
  );
};
