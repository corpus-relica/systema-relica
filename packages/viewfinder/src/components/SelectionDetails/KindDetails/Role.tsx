import type { Uid } from "@relica/types";
import React from "react";
import { EntityRefList, NamedRef } from "../shared/EntityRefList";
import { Grant, GrantGroups } from "../shared/GrantGroups";
import { RelatedGroups, RelatedRef } from "../shared/OneStep";

interface RoleKindDetailsProps {
  possible_players?: Grant[];
  required_by?: RelatedRef[];
  by_definition_role_of?: NamedRef[];
  [key: string]: any;
}

/** Which place a requiring relation gives the role (4731 / 4733). */
const PLACE: Record<Uid, string> = {
  "4731": "as role 1",
  "4733": "as role 2",
};

/**
 * A kind of role (#1232), read from the model: the kinds that can play it,
 * inherited from the nearest level of its chain that grants any, grouped by
 * that level as a kind's roles are (#1201); the relations that require it,
 * by place; and what it is by definition a role of.
 */
const RoleKindDetails: React.FC<RoleKindDetailsProps> = ({
  possible_players,
  required_by,
  by_definition_role_of,
}) => (
  <>
    <GrantGroups title="Possible players" grants={possible_players} />
    <RelatedGroups
      title="Required by"
      items={(required_by ?? []).map((item) => ({
        ...item,
        relation: {
          ...item.relation,
          name: PLACE[item.relation.uid] ?? item.relation.name,
        },
      }))}
    />
    <EntityRefList
      title="By definition a role of"
      refs={by_definition_role_of}
      hideWhenEmpty
    />
  </>
);

export default RoleKindDetails;
