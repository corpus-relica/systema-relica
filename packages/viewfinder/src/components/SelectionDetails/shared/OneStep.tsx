import React from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { EntityRefLink, NamedRef } from "./EntityRefList";
import type { Uid } from "@relica/types";

/**
 * Building blocks for one-step panel sections (#1155, #1230): a titled
 * section, a line, "None", an entity's aspects with their values, and facts
 * grouped by their relation's phrase.
 */

export const Section: React.FC<{
  title: string;
  children: React.ReactNode;
}> = ({ title, children }) => (
  <Box>
    <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
      {title}
    </Typography>
    {children}
  </Box>
);

export const Line: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Typography variant="body2" sx={{ ml: 1 }}>
    {children}
  </Typography>
);

export const None: React.FC = () => (
  <Typography variant="body2" sx={{ ml: 1, fontStyle: "italic", opacity: 0.5 }}>
    None
  </Typography>
);

/** An aspect an entity has, with its kind (1225) and value (5020 / 5025). */
export interface PossessedAspect extends NamedRef {
  classifier: NamedRef | null;
  value: (NamedRef & { unit: NamedRef | null }) | null;
}

/**
 * An entity's aspects as "temperature: 70.6 degree Fahrenheit", the kind
 * linking to the aspect (#1155 D4). "None" when it has none, unless
 * `hideWhenEmpty` (an occurrence's aspects are optional, #1230).
 */
export const AspectList: React.FC<{
  aspects?: PossessedAspect[];
  hideWhenEmpty?: boolean;
}> = ({ aspects, hideWhenEmpty }) => {
  if (hideWhenEmpty && !aspects?.length) return null;
  return (
    <Section title="Aspects">
      {aspects && aspects.length > 0 ? (
        aspects.map((aspect) => (
          <Line key={aspect.uid}>
            <EntityRefLink
              entity={{
                uid: aspect.uid,
                name: aspect.classifier?.name || aspect.name,
              }}
            />
            {aspect.value &&
              `: ${aspect.value.name}${
                aspect.value.unit ? ` ${aspect.value.unit.name}` : ""
              }`}
          </Line>
        ))
      ) : (
        <None />
      )}
    </Section>
  );
};

/** A fact's other end with the fact's relation, as Clarity2 sends it. */
export interface RelatedRef {
  relation: NamedRef;
  thing: NamedRef;
  factUid: Uid;
}

/**
 * Facts grouped by their relation's phrase ("has as participant: Reyes
 * sedan, Blake pickup"), relations in the order they first appear (#1230).
 * Hidden when there are none.
 */
export const RelatedGroups: React.FC<{
  title: string;
  items?: RelatedRef[];
}> = ({ title, items }) => {
  if (!items || items.length === 0) return null;
  const groups = new Map<string, RelatedRef[]>();
  for (const item of items) {
    const key = item.relation.name || String(item.relation.uid);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }
  return (
    <Section title={title}>
      {Array.from(groups.entries()).map(([phrase, group]) => (
        <Line key={phrase}>
          <span style={{ opacity: 0.8 }}>{phrase}: </span>
          {group.map((item, index) => (
            <React.Fragment key={item.factUid}>
              {index > 0 && ", "}
              <EntityRefLink entity={item.thing} />
            </React.Fragment>
          ))}
        </Line>
      ))}
    </Section>
  );
};
