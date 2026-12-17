import React from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { EntityRefList, NamedRef } from "./EntityRefList";
import type { Uid } from "@relica/types";

/** One of a thing's names, as Clarity2 sends it (#1227). */
export interface EntityName {
  name: string;
  relation: NamedRef;
  /** The fact's language when it isn't English or international. */
  language: NamedRef | null;
  factUid: Uid;
  /** For a symbol, the term it stands for ("Mohm" for megaohm). */
  of?: string | null;
}

/** What each name relation's names are called on the panel. */
const NAME_GROUPS: Record<Uid, string> = {
  "1981": "Synonyms",
  "1982": "Abbreviations",
  "1983": "Codes",
  "5523": "Symbols",
  "1984": "Noun forms",
  "1985": "Active forms",
  "5668": "Infinitives",
  "6066": "Base phrases",
  "1986": "Inverse phrases",
};

/**
 * A thing's names (#1227): synonyms, abbreviations, codes, symbols, noun
 * and active forms, infinitives and inverse phrases, grouped by relation in
 * the order Clarity2 sends them, a name's language after it when it isn't
 * English, and a symbol's term ("Mohm for megaohm": the library names most
 * units by their symbol). Hidden when it has none.
 */
/**
 * A relation's forward and backward phrases are how its facts read (#1113):
 * its base phrases (6066) and inverse phrases (1986) on Gellish 2020 (#17).
 * Its 1981 synonyms are other names for it ("part-whole relation").
 */
const RELATION_NAME_GROUPS: Record<Uid, string> = {
  "6066": "Reads as",
  "1986": "Reads backward as",
};

export const NamesSection: React.FC<{
  names?: EntityName[] | null;
  /** A relation's phrases are titled as readings (#1232). */
  category?: string;
}> = ({ names, category }) => {
  if (!names || names.length === 0) return null;
  const groups = new Map<Uid, EntityName[]>();
  for (const name of names) {
    const rel = name.relation.uid;
    if (!groups.has(rel)) groups.set(rel, []);
    groups.get(rel)!.push(name);
  }
  return (
    <Box>
      <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
        Names
      </Typography>
      {Array.from(groups.entries()).map(([rel, group]) => (
        <Box key={rel} sx={{ ml: 1, mb: 0.5 }}>
          <Typography variant="body2" sx={{ opacity: 0.8 }}>
            {(category === "relation" && RELATION_NAME_GROUPS[rel]) ||
              NAME_GROUPS[rel] ||
              group[0].relation.name}
          </Typography>
          {group.map((name) => (
            <Typography key={name.factUid} variant="body2" sx={{ ml: 2 }}>
              {name.name}
              {name.of && name.of !== name.name && (
                <span style={{ opacity: 0.6 }}> for {name.of}</span>
              )}
              {name.language && (
                <span style={{ opacity: 0.6 }}> ({name.language.name})</span>
              )}
            </Typography>
          ))}
        </Box>
      ))}
    </Box>
  );
};

/**
 * A kind's subtypes and individuals (#1227): the first 25 and how many
 * there are, each hidden when there are none. The full lists belong to a
 * focused view, not the panel.
 */
export const KindMembers: React.FC<{
  subtypes?: NamedRef[];
  subtypes_total?: number;
  individuals?: NamedRef[];
  individuals_total?: number;
}> = ({ subtypes, subtypes_total, individuals, individuals_total }) => (
  <>
    <EntityRefList
      title="Subtypes"
      refs={subtypes}
      total={subtypes_total}
      hideWhenEmpty
    />
    <EntityRefList
      title="Individuals"
      refs={individuals}
      total={individuals_total}
      hideWhenEmpty
    />
  </>
);
