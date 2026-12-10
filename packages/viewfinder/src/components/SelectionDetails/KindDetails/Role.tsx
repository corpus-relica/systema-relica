import { REQUIRES_ROLE_1, REQUIRES_ROLE_2, type Uid } from "@relica/types";
import React from "react";
import { Grant, GrantGroups } from "../shared/GrantGroups";
import { RelatedGroups, RelatedRef } from "../shared/OneStep";

interface RoleKindDetailsProps {
  possible_players?: Grant[];
  required_by?: RelatedRef[];
  [key: string]: any;
}

/** Which place a requiring relation gives the role (5944 / 5945, #16). */
const PLACE: Record<Uid, string> = {
  [REQUIRES_ROLE_1]: "as role 1",
  [REQUIRES_ROLE_2]: "as role 2",
};

/**
 * A kind of role (#1232), read from the model: the kinds that can play it,
 * inherited from the nearest level of its chain that grants any, grouped by
 * that level as a kind's roles are (#1201), and the relations that require
 * it, by place. On Gellish 2020 "by definition a role of" (5343) is the grant
 * itself, so it shows among the players (#16).
 */
const RoleKindDetails: React.FC<RoleKindDetailsProps> = ({
  possible_players,
  required_by,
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
  </>
);

export default RoleKindDetails;
