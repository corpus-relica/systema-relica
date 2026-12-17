import React, { useState } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { EntityRefLink, NamedRef } from "./EntityRefList";
import type { Uid } from "@relica/types";

/**
 * Something a kind has by being that kind, granted on the kind itself or
 * on a supertype, as Clarity2 sends a kind's possible roles and defining
 * aspects (#1201).
 */
export interface Grant extends NamedRef {
  grantedBy: NamedRef;
  own: boolean;
  factUid: Uid;
}

interface GrantGroupsProps<G extends Grant> {
  title: string;
  /** Nearest grantor first, as the model lists them. */
  grants?: G[] | null;
  /** Text after a name, e.g. a defining aspect's value. */
  suffix?: (grant: G) => React.ReactNode;
  /** Show nothing at all when there are no grants (instead of "None"). */
  hideWhenEmpty?: boolean;
}

interface Group<G> {
  grantor: NamedRef;
  own: boolean;
  grants: G[];
}

/** The grants by grantor, in the order the grantors first appear. */
const groupByGrantor = <G extends Grant>(grants: G[]): Group<G>[] => {
  const groups = new Map<Uid, Group<G>>();
  for (const grant of grants) {
    const uid = grant.grantedBy.uid;
    if (!groups.has(uid)) {
      groups.set(uid, { grantor: grant.grantedBy, own: grant.own, grants: [] });
    }
    groups.get(uid)!.grants.push(grant);
  }
  return Array.from(groups.values());
};

/**
 * How many groups start open: the kind's own grants and the nearest
 * supertype that grants anything; the rest start folded (#1201 D7).
 */
const openAtFirst = (groups: Group<unknown>[]) => (groups[0]?.own ? 2 : 1);

const headerStyle: React.CSSProperties = { cursor: "pointer" };

/**
 * A kind's grants grouped by the kind that grants them: "Own" first, then
 * "From <supertype>" for each supertype, nearest first (#1201).
 */
export const GrantGroups = <G extends Grant>({
  title,
  grants,
  suffix,
  hideWhenEmpty,
}: GrantGroupsProps<G>) => {
  const groups = groupByGrantor(grants ?? []);
  const [open, setOpen] = useState<Record<Uid, boolean>>({});

  if (groups.length === 0 && hideWhenEmpty) return null;

  const isOpen = (index: number, group: Group<G>) =>
    open[group.grantor.uid] ?? index < openAtFirst(groups);

  return (
    <Box>
      <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
        {title} ({(grants ?? []).length})
      </Typography>
      {groups.length === 0 && (
        <Typography
          variant="body2"
          sx={{ ml: 1, fontStyle: "italic", opacity: 0.5 }}
        >
          None
        </Typography>
      )}
      {groups.map((group, index) => {
        const shown = isOpen(index, group);
        const label = group.own ? "Own" : `From ${group.grantor.name}`;
        return (
          <Box key={group.grantor.uid} sx={{ ml: 1, mb: 0.5 }}>
            <Typography
              variant="body2"
              sx={{ opacity: 0.8 }}
              style={headerStyle}
              role="button"
              aria-expanded={shown}
              onClick={() => setOpen({ ...open, [group.grantor.uid]: !shown })}
            >
              {shown ? "▾" : "▸"} {label} ({group.grants.length})
            </Typography>
            {shown &&
              group.grants.map((grant) => (
                <Typography key={grant.factUid} variant="body2" sx={{ ml: 2 }}>
                  <EntityRefLink entity={grant} />
                  {suffix?.(grant)}
                </Typography>
              ))}
          </Box>
        );
      })}
    </Box>
  );
};

/** An aspect a kind has by definition, with its value if it has one (#1201). */
export interface DefiningAspect extends Grant {
  value: NamedRef | null;
}

/**
 * A kind's defining aspects, "colour of a red car: red", grouped like its
 * roles and hidden when it has none (#1201; kinds of state too, #1155).
 */
export const DefiningAspects: React.FC<{
  aspects?: DefiningAspect[] | null;
}> = ({ aspects }) => (
  <GrantGroups
    title="Defining Aspects"
    grants={aspects}
    suffix={(aspect) => (aspect.value ? `: ${aspect.value.name}` : null)}
    hideWhenEmpty
  />
);
