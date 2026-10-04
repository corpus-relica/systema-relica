import React, { useState, useEffect } from "react";
import { useStore } from "react-admin";
import { useQuery } from "@tanstack/react-query";

import { retrieveKindModel } from "../../../CCClient.js";

import { sockSendCC } from "../../../socket.js";

import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Tabs from "@mui/material/Tabs";
import Tab from "@mui/material/Tab";
import { CopyAll as CopyAllIcon } from "@mui/icons-material";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import Chip from "@mui/material/Chip";

import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Paper from "@mui/material/Paper";

import {
  PanelChrome,
  EntityBadge,
  UIDChip,
  DefinitionDisplay,
  CollectionChips,
  ValidationIndicator,
  MethodsPanel,
} from "../shared";
import { panelTabSx } from "../shared/styles";
import { useEntityDefinitiveFactCollection } from "../hooks/useCollections";
import { useEntityFacts } from "../hooks/useEntityFacts";

import Specialization from "../display/Specialization.js";
import Definition from "../display/Definition.js";
import PossibleRole from "../display/PossibleRole.js";

import PhysicalObjectKindDetails from "./PhysicalObject.js";
import AspectKindDetails from "./Aspect.js";
import InformationKindDetails from "./Information.js";
import RoleKindDetails from "./Role.js";
import RelationKindDetails from "./Relation.js";
import OccurrenceKindDetails from "./Occurrence.js";
import StateKindDetails from "./State.js";
import RelationUsages from "./RelationUsages";

const KindDetails: React.FC = () => {
  const [selectedNode, setSelectedNode] = useStore("selectedNode");
  const [activeTab, setActiveTab] = useState(0);
  // #948: external tab reveal (e.g. context menu "show usages")
  const [requestedTab, setRequestedTab] = useStore<string | null>(
    "kindDetails.requestedTab",
    null,
  );

  const { isLoading, error, data } = useQuery({
    queryKey: ["kindModel", selectedNode],
    queryFn: () =>
      selectedNode
        ? retrieveKindModel(selectedNode).then((res) => res.model)
        : Promise.resolve(null),
    enabled: !!selectedNode, // This disables the query if selectedNode is null
  });

  const isRelation = data?.category === "relation";

  useEffect(() => {
    if (requestedTab === "usages" && isRelation) {
      setActiveTab(4);
      setRequestedTab(null);
    }
  }, [requestedTab, isRelation, setRequestedTab]);

  // Conditional tab set: clamp back to Overview if the selection changes to a
  // non-relation kind while the Usages tab (index 4) is active.
  useEffect(() => {
    if (!isRelation && activeTab === 4) {
      setActiveTab(0);
    }
  }, [isRelation, activeTab]);

  console.log("KindDetails data: ", data);

  // Handle close functionality
  const handleClose = () => {
    setSelectedNode(null);
  };

  // Collection management for definitive fact
  const { data: definitiveFactCollection } =
    useEntityDefinitiveFactCollection(selectedNode);

  // Fetch all related facts for the Facts tab
  const { data: entityFacts } = useEntityFacts(selectedNode);

  console.log("FOOBARBAZ $$$$$$$$$$$ ", definitiveFactCollection);
  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        ((event.ctrlKey || event.metaKey) &&
          event.key === "c" &&
          !event.target) ||
        (event.target as HTMLElement).tagName !== "INPUT"
      ) {
        // Only trigger copy if not focused on an input field
        if (
          document.activeElement?.tagName !== "INPUT" &&
          document.activeElement?.tagName !== "TEXTAREA"
        ) {
          event.preventDefault();
          pushDataToClipboard();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [data]); // Re-register when data changes

  if (!selectedNode) {
    return (
      <PanelChrome title="Kind Details" onClose={handleClose}>
        <Box sx={{ display: "flex", justifyContent: "center", p: 2 }}>
          <ValidationIndicator status="warning" message="No entity selected" />
        </Box>
      </PanelChrome>
    );
  }

  if (isLoading) {
    return (
      <PanelChrome title="Kind Details" onClose={handleClose}>
        <Box sx={{ display: "flex", justifyContent: "center", p: 2 }}>
          <ValidationIndicator
            status="loading"
            message="Loading entity data..."
          />
        </Box>
      </PanelChrome>
    );
  }

  if (error) {
    return (
      <PanelChrome title="Kind Details" onClose={handleClose}>
        <Box sx={{ display: "flex", justifyContent: "center", p: 2 }}>
          <ValidationIndicator
            status="error"
            message={`Error: ${error.message}`}
            tooltip="Failed to load entity data. Try refreshing or selecting a different entity."
          />
        </Box>
      </PanelChrome>
    );
  }

  const {
    uid,
    name,
    nature,
    category,
    supertypes,
    definitions,
    facts: modelFacts,
    possRoles,
    reqRole1,
    reqRole2,
  } = data;

  // Prefer fetched facts over model facts
  const facts =
    entityFacts && entityFacts.length > 0 ? entityFacts : modelFacts;

  // Derive synonyms (1981) and inverse phrases (1986) from facts.
  // Self-referential facts appear twice in all-related-facts (lh + rh query), so dedupe by fact_uid.
  const synonymFacts = facts
    ? Array.from(
        new Map(
          facts
            .filter(
              (f: any) =>
                f.rel_type_uid === 1981 && Number(f.lh_object_uid) === uid,
            )
            .map((f: any) => [f.fact_uid, f]),
        ).values(),
      )
    : [];
  const inversePhraseFacts = facts
    ? Array.from(
        new Map(
          facts
            .filter(
              (f: any) =>
                f.rel_type_uid === 1986 && Number(f.lh_object_uid) === uid,
            )
            .map((f: any) => [f.fact_uid, f]),
        ).values(),
      )
    : [];

  if (!definitions) {
    return (
      <PanelChrome title="Kind Details" onClose={handleClose}>
        <Box sx={{ display: "flex", justifyContent: "center", p: 2 }}>
          <ValidationIndicator
            status="warning"
            message="No definitions found for this entity"
            tooltip="This entity may not have been fully loaded or may be missing definition data."
          />
        </Box>
      </PanelChrome>
    );
  }

  // Try to extract real fact UIDs from the facts array for definitional facts
  // Only include facts where this entity is the subject (LH object)
  const defFacts = facts
    ? facts
        .filter(
          (f: any) =>
            Number(f.lh_object_uid) === uid &&
            (f.rel_type_uid === 1146 || f.rel_type_uid === 1225) &&
            (f.partial_definition || f.full_definition),
        )
        .map((f: any) => ({
          fact_uid: f.fact_uid,
          partial_definition: f.partial_definition || "",
          full_definition: f.full_definition || "",
        }))
    : [];

  // Fall back to string definitions if no facts with UIDs available
  const displayDefs =
    defFacts.length > 0
      ? defFacts
      : definitions.map((def: string) => ({
          fact_uid: 0,
          full_definition: def,
          partial_definition: "",
        }));

  const defsComp = (
    <DefinitionDisplay definitions={displayDefs} editable={false} />
  );
  // A value (#1156) has no supertypes, only what it is a value of.
  const specComp = <Specialization uids={supertypes ?? []} childUID={uid} />;

  let catComp;
  switch (category) {
    case "physical-object":
    case "physical object":
      catComp = <PhysicalObjectKindDetails {...data} />;
      break;
    case "aspect":
      catComp = <AspectKindDetails {...data} />;
      break;
    case "information":
      catComp = <InformationKindDetails {...data} />;
      break;
    case "role":
      catComp = <RoleKindDetails {...data} facts={facts} />;
      break;
    case "relation":
      catComp = <RelationKindDetails {...data} />;
      break;
    case "occurrence":
      catComp = <OccurrenceKindDetails {...data} />;
      break;
    case "state":
      catComp = <StateKindDetails {...data} />;
      break;
    default:
      catComp = <div>Unknown Entity Category: {category}</div>;
      break;
  }

  // <Typography size="18px" style={{ fontWeight: 800, color: "black" }}>
  //   {category}
  // </Typography>

  // const synFacts = facts.filter((fact) => fact.rel_type_uid === 1981);

  // const specialization = data[1146];
  // const synonyms = data[1981];
  // const inverses = data[1986];
  // const reqRole1 = data[4731];
  // const reqRole2 = data[4733];
  // const possRoles = data[4714];

  const loadAllPossRoles = (uid: number) => {
    // TODO: Implement batch loading for possible roles
    // This was stubbed out as requested - implement later
    console.log("TODO: Batch load possible roles for UID:", uid);
    // possRoles.forEach((possRole) => {
    //   sockSendCC("user", "loadEntity", { uid: possRole });
    // });
  };

  const pushDataToClipboard = async () => {
    try {
      // Enhanced copy functionality - multiple formats
      const copyData = {
        entity: {
          uid,
          name,
          nature: nature || "kind",
          category,
        },
        metadata: {
          supertypes,
          synonyms: synonymFacts.map((f: any) => f.lh_object_name),
          definitions,
        },
        timestamp: new Date().toISOString(),
      };

      await navigator.clipboard.writeText(JSON.stringify(copyData, null, 2));

      // TODO: Add success notification feedback
      console.log("Entity data copied to clipboard");
    } catch (error) {
      console.error("Failed to copy to clipboard:", error);
      // Fallback for older browsers
      const textArea = document.createElement("textarea");
      textArea.value = JSON.stringify(data);
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand("copy");
      document.body.removeChild(textArea);
    }
  };

  // const text = `${uid} (${type}) :: ${name}`;
  // const factTableRows = facts.map((fact) => {
  //   return (
  //     <TableRow>
  //       <TableCell>
  //         <Typography size="10px">{fact.lh_object_name}</Typography>
  //       </TableCell>
  //       <TableCell>
  //         <Typography size="10px">{fact.rel_type_name}</Typography>
  //       </TableCell>
  //       <TableCell>
  //         <Typography size="10px">{fact.rh_object_name}</Typography>
  //       </TableCell>
  //     </TableRow>
  //   );
  // });

  // console.log("data: ", data);

  // Create entity object for EntityBadge
  const entity = {
    uid,
    name,
    nature: nature || "kind", // Default to 'kind' since this is KindDetails
    category: category?.replace(" ", "-") || "anything", // Convert to kebab-case for styling
  };

  return (
    <PanelChrome
      title={
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <EntityBadge entity={entity} size="medium" />
          <UIDChip uid={uid} copyable />
        </Box>
      }
      subtitle={category}
      onClose={handleClose}
      actions={[
        <IconButton
          size="small"
          onClick={pushDataToClipboard}
          sx={{ color: "text.secondary" }}
          title="Copy entity data to clipboard"
        >
          <CopyAllIcon fontSize="small" />
        </IconButton>,
      ]}
      noPadding
    >
      <Tabs
        value={activeTab}
        onChange={(_, v) => setActiveTab(v)}
        sx={panelTabSx}
      >
        <Tab label="Overview" />
        <Tab label="Methods" />
        <Tab label="Facts" />
        <Tab label="Collections" />
        {isRelation && <Tab label="Usages" />}
      </Tabs>

      {/* Overview Tab */}
      {activeTab === 0 && (
        <Stack direction="column" spacing={2} sx={{ p: 2 }}>
          {/* Collection from Definitive Fact (Read-only) */}
          <Box>
            <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
              Definitive Fact Collection
            </Typography>
            <CollectionChips
              collections={
                definitiveFactCollection &&
                definitiveFactCollection.collection_uid
                  ? [
                      {
                        uid: definitiveFactCollection.collection_uid,
                        name:
                          definitiveFactCollection.collection_name ||
                          `Collection ${definitiveFactCollection.collection_uid}`,
                      },
                    ]
                  : []
              }
              editable={false}
            />
            {definitiveFactCollection?.fact_uid && (
              <Typography
                variant="caption"
                sx={{ color: "text.secondary", mt: 0.5 }}
              >
                From definitive fact #{definitiveFactCollection.fact_uid}
              </Typography>
            )}
          </Box>

          {specComp}

          {synonymFacts.length > 0 && (
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
                Synonyms
              </Typography>
              {synonymFacts.map((f: any) => (
                <Typography key={f.fact_uid} variant="body2" sx={{ ml: 1 }}>
                  {f.lh_object_name}
                </Typography>
              ))}
            </Box>
          )}

          {/* Inverse Phrases — directly beneath synonyms */}
          {inversePhraseFacts.length > 0 && (
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
                Inverse Phrases
              </Typography>
              {inversePhraseFacts.map((f: any) => (
                <Typography key={f.fact_uid} variant="body2" sx={{ ml: 1 }}>
                  {f.lh_object_name}
                </Typography>
              ))}
            </Box>
          )}

          {defsComp}
          {catComp}

          {/* Required Roles */}
          {((reqRole1 && reqRole1.length > 0) ||
            (reqRole2 && reqRole2.length > 0)) && (
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
                Required Roles:
              </Typography>
              {reqRole1 && reqRole1.length > 0 && (
                <Typography variant="body2" sx={{ ml: 1 }}>
                  Role 1: {reqRole1.join(", ")}
                </Typography>
              )}
              {reqRole2 && reqRole2.length > 0 && (
                <Typography variant="body2" sx={{ ml: 1 }}>
                  Role 2: {reqRole2.join(", ")}
                </Typography>
              )}
            </Box>
          )}

          {/* Possible Roles */}
          {possRoles && possRoles.length > 0 && (
            <Box>
              <Stack
                direction="row"
                spacing={1}
                sx={{ mb: 1, alignItems: "center" }}
              >
                <Typography
                  variant="caption"
                  sx={{
                    fontWeight: 600,
                    cursor: "pointer",
                    color: "primary.main",
                    "&:hover": { textDecoration: "underline" },
                  }}
                  onClick={() => loadAllPossRoles(uid)}
                  title="Load all possible roles (TODO: implement batch loading)"
                >
                  [Load All]
                </Typography>
                <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                  Possible Roles:
                </Typography>
              </Stack>
              {possRoles.map((roleUID: number) => (
                <PossibleRole key={roleUID} uid={roleUID} roleplayerUID={uid} />
              ))}
            </Box>
          )}
        </Stack>
      )}

      {/* Methods Tab */}
      {activeTab === 1 && <MethodsPanel entityUid={uid} />}

      {/* Facts Tab */}
      {activeTab === 2 && (
        <Box sx={{ p: 2 }}>
          {facts && facts.length > 0 ? (
            <TableContainer
              sx={{
                maxHeight: 400,
                backgroundColor: "background.default",
                borderRadius: 1,
              }}
            >
              <Table size="small" stickyHeader>
                <TableHead>
                  <TableRow>
                    {["LH Object", "Relation", "RH Object"].map((label) => (
                      <TableCell
                        key={label}
                        sx={{
                          fontWeight: 600,
                          fontSize: "0.65rem",
                          color: "text.secondary",
                          backgroundColor: "background.default",
                          borderColor: "divider",
                          py: 0.5,
                        }}
                      >
                        {label}
                      </TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {facts.map((fact: any, index: number) => (
                    <TableRow
                      key={index}
                      sx={{
                        backgroundColor:
                          index % 2 === 0 ? "action.hover" : "transparent",
                        "&:hover": { backgroundColor: "action.selected" },
                      }}
                    >
                      <TableCell
                        sx={{
                          color: "text.primary",
                          fontSize: "0.65rem",
                          py: 0.5,
                          borderColor: "divider",
                        }}
                      >
                        {fact.lh_object_name}
                      </TableCell>
                      <TableCell
                        sx={{
                          color: "text.secondary",
                          fontSize: "0.65rem",
                          py: 0.5,
                          borderColor: "divider",
                        }}
                      >
                        {fact.rel_type_name}
                      </TableCell>
                      <TableCell
                        sx={{
                          color: "text.primary",
                          fontSize: "0.65rem",
                          py: 0.5,
                          borderColor: "divider",
                        }}
                      >
                        {fact.rh_object_name}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          ) : (
            <Typography
              variant="body2"
              sx={{ fontStyle: "italic", opacity: 0.5, fontSize: "0.75rem" }}
            >
              No facts available.
            </Typography>
          )}
        </Box>
      )}

      {/* Collections Tab */}
      {activeTab === 3 && (
        <Box sx={{ p: 2 }}>
          {(() => {
            const collectionMap = new Map<
              number,
              { name: string; count: number }
            >();
            if (facts) {
              facts.forEach((f: any) => {
                if (f.collection_uid) {
                  const existing = collectionMap.get(f.collection_uid);
                  if (existing) {
                    existing.count++;
                  } else {
                    collectionMap.set(f.collection_uid, {
                      name:
                        f.collection_name || `Collection ${f.collection_uid}`,
                      count: 1,
                    });
                  }
                }
              });
            }
            const collections = Array.from(collectionMap.entries());
            if (collections.length === 0) {
              return (
                <Typography
                  variant="body2"
                  sx={{
                    fontStyle: "italic",
                    opacity: 0.5,
                    fontSize: "0.75rem",
                  }}
                >
                  No collections found.
                </Typography>
              );
            }
            return (
              <Stack spacing={1}>
                {collections.map(([uid, { name, count }]) => (
                  <Box
                    key={uid}
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      px: 1,
                      py: 0.5,
                      borderRadius: 1,
                      "&:hover": { backgroundColor: "action.hover" },
                    }}
                  >
                    <Typography variant="body2" sx={{ fontSize: "0.75rem" }}>
                      {name}
                    </Typography>
                    <Chip
                      label={`${count} facts`}
                      size="small"
                      sx={{ fontSize: "0.6rem", height: 20 }}
                    />
                  </Box>
                ))}
              </Stack>
            );
          })()}
        </Box>
      )}

      {/* Usages Tab (#948) — facts USING this relation kind as predicate */}
      {activeTab === 4 && isRelation && <RelationUsages uid={uid} />}
    </PanelChrome>
  );
};

export default KindDetails;

{
  /*<Box>
        <Stack direction="row" spacing="1">
          <Box>
            <Typography size="18px" style={{ fontWeight: 800, color: "black" }}>
              {text}
            </Typography>
            <Typography size="12px" style={{ fontWeight: 500, color: "black" }}>
              Specialization:
            </Typography>
            {specialization && specialization.length > 0 && (
              <Specialization uids={specialization} childUID={uid} />
            )}
            <Synonyms synonymFacts={synFacts} />
          </Box>
          <IconButton aria-label="copy to clipboard">
            <CopyAllIcon onClick={pushDataToClipboard} />
          </IconButton>
        </Stack>
        {category && (
          <Stack direction="row" spacing="1">
            <Typography size="12px" style={{ fontWeight: 600 }}>
              Category:
            </Typography>
            <Typography size="12px">{category}</Typography>
          </Stack>
        )}
        {definition && <Definition definitions={definition} />}

        {inverses && inverses.length > 0 && (
          <Box>
            <Typography size="12px" style={{ fontWeight: 600 }}>
              Inverses:
            </Typography>
            <Typography size="12px">{inverses.join(", ")}</Typography>
          </Box>
        )}

        {((reqRole1 && reqRole1.length > 0) ||
          (reqRole2 && reqRole2.length > 0)) && (
          <Box>
            <Typography size="12px" style={{ fontWeight: 600 }}>
              Required Roles:
            </Typography>
            <Typography size="12px">{reqRole1.join(", ")}</Typography>
            <Typography size="12px">{reqRole2.join(", ")}</Typography>
          </Box>
        )}

        {possRoles && possRoles.length > 0 && (
          <Box>
            <Stack direction="row" gap="xxsmall">
              <Typography
                size="12px"
                style={{ fontWeight: 600 }}
                onClick={loadAllPossRoles}
              >
                [x]
              </Typography>
              <Typography size="12px" style={{ fontWeight: 600 }}>
                Possible Roles:
              </Typography>
            </Stack>
            {possRoles.map((roleUID) => {
              //check if is one of known entities
              // if so return the entity name
              // otherwise just return the id with a link to load entity
              return <PossibleRole uid={roleUID} roleplayerUID={uid} />;
            })}
          </Box>
        )}

        {facts && facts.length > 0 && (
          <Box>
            <Typography size="12px" style={{ fontWeight: 600 }}>
              AllRelatedFacts:
            </Typography>
            {/*<TableContainer component={Paper}>
              <Table>
                <TableBody>{factTableRows}</TableBody>
              </Table>
            </TableContainer>*/
}
//       <WorkflowFactsVisualizer facts={facts} sparse={true} />
//     </Box>
//   )}
// </Box>*/}
