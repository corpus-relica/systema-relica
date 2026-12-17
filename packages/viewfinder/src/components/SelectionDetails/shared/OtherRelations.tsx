import React from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { EntityRefLink, NamedRef } from "./EntityRefList";
import type { Uid } from "@relica/types";

/** One stored fact, as its sentence (#1228). */
interface FactSentence {
  factUid: Uid;
  lh: NamedRef;
  phrase: string;
  rh: NamedRef;
}

/** A relation's facts no section shows: the first ones, and how many. */
export interface OtherRelation {
  relation: NamedRef;
  total: number;
  facts: FactSentence[];
}

/**
 * An entity's one-step facts that no section shows (#1228): grouped by
 * relation, each as its stored sentence with both ends linked ("Jean-Claude
 * is father of Marc-Philippe"), which reads right whichever way the fact is
 * stored. The first ten of each relation; the full list is the Facts tab.
 * Hidden when there are none.
 */
export const OtherRelations: React.FC<{
  relations?: OtherRelation[] | null;
}> = ({ relations }) => {
  if (!relations || relations.length === 0) return null;
  return (
    <Box>
      <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
        Other relations
      </Typography>
      {relations.map((group) => (
        <Box key={group.relation.uid} sx={{ ml: 1, mb: 0.5 }}>
          <Typography variant="body2" sx={{ opacity: 0.8 }}>
            {group.relation.name || `relation ${group.relation.uid}`} (
            {group.total})
          </Typography>
          {group.facts.map((fact) => (
            <Typography key={fact.factUid} variant="body2" sx={{ ml: 2 }}>
              <EntityRefLink entity={fact.lh} /> {fact.phrase}{" "}
              <EntityRefLink entity={fact.rh} />
            </Typography>
          ))}
          {group.total > group.facts.length && (
            <Typography
              variant="body2"
              sx={{ ml: 2, fontStyle: "italic", opacity: 0.7 }}
            >
              and {(group.total - group.facts.length).toLocaleString("en-US")}{" "}
              more
            </Typography>
          )}
        </Box>
      ))}
    </Box>
  );
};
