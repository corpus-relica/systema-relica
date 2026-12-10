import React from "react";
import { observer } from "mobx-react-lite";
import { toJS } from "mobx";
import { useStores } from "../context/RootStoreContext";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import ListItemText from "@mui/material/ListItemText";
import Divider from "@mui/material/Divider";
import {
  CLASSIFICATION,
  QUALIFICATION,
  SPECIALIZATION,
  type Fact,
  type Uid,
} from "@relica/types";

/** The relations that define a thing: its own name is on their left. */
const DEFINING_RELATIONS: Uid[] = [SPECIALIZATION, QUALIFICATION, CLASSIFICATION];

interface Var {
  uid: Uid;
  name: string;
  possibleValues: Uid[];
  isResolved: boolean;
}

interface QueryResults {
  groundingFacts: any[]; // You might want to define a more specific type for groundFacts
  facts: any[]; // You might want to define a more specific type for facts
  vars: Var[];
}

const QueryResultsDisplay: React.FC = observer(() => {
  const rootStore = useStores();
  const queryResults: QueryResults = rootStore.queryResult || {
    groundingFacts: [],
    facts: [],
    vars: [],
  };

  const getResolvedName = (uid: Uid): string => {
    const allFacts = [...queryResults.groundingFacts, ...queryResults.facts];
    const fact = toJS(allFacts).find(
      (f) =>
        DEFINING_RELATIONS.includes(f.rel_type_uid) &&
        f.lh_object_uid === uid,
    );
    return fact
      ? fact.lh_object_uid === uid
        ? fact.lh_object_name
        : fact.rh_object_name
      : `Unknown (${uid})`;
  };

  const findGroundingFact = (uid: Uid): Fact | undefined => {
    const allFacts = [...queryResults.groundingFacts, ...queryResults.facts];
    const fact = toJS(allFacts).find(
      (f) =>
        DEFINING_RELATIONS.includes(f.rel_type_uid) &&
        f.lh_object_uid === uid,
    );
    return fact;
  };

  return (
    <Box sx={{ height: "100%", overflow: "auto", position: "relative" }}>
      {queryResults.vars.map((variable) => (
        <Box key={variable.uid} sx={{ mb: 1 }}>
          <Typography
            variant="subtitle2"
            sx={{
              position: "sticky",
              top: 0,
              bgcolor: "background.paper",
              zIndex: 1,
              py: 0.5,
              fontWeight: "bold",
            }}
          >
            {variable.name} (UID: {variable.uid})
          </Typography>
          <List dense disablePadding>
            {variable.possibleValues.map((value, index) => {
              const groundingFact = findGroundingFact(value);
              const name = groundingFact?.lh_object_name ?? `UID ${value}`;
              return (
                <React.Fragment key={value}>
                  {index > 0 && <Divider />}
                  <ListItem sx={{ py: 0.25 }}>
                    <ListItemText
                      primary={name}
                      secondary={
                        <React.Fragment>
                          <Typography variant="caption" color="textSecondary">
                            UID: {value}
                          </Typography>
                          {groundingFact && (
                            <Typography
                              variant="caption"
                              color="textSecondary"
                              component={"div"}
                            >
                              <Typography
                                variant="caption"
                                color="textSecondary"
                              >
                                {groundingFact.rel_type_name}
                              </Typography>{" "}
                              <Typography
                                variant="caption"
                                color="textSecondary"
                              >
                                {groundingFact.rh_object_name}
                              </Typography>
                            </Typography>
                          )}
                        </React.Fragment>
                      }
                      primaryTypographyProps={{ variant: "body2" }}
                      secondaryTypographyProps={{ variant: "caption" }}
                    />
                  </ListItem>
                </React.Fragment>
              );
            })}
          </List>
        </Box>
      ))}
    </Box>
  );
});

export default QueryResultsDisplay;
