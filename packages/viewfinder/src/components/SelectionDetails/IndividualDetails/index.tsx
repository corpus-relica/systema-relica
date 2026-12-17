import React, { useContext, useState, useEffect } from "react";
import { useStore } from "react-admin";
import { useQuery } from "@tanstack/react-query";

// import Grid from "@mui/material/Grid";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Tabs from "@mui/material/Tabs";
import Tab from "@mui/material/Tab";
import Typography from "@mui/material/Typography";
import IconButton from "@mui/material/IconButton";
import Chip from "@mui/material/Chip";
import { FileCopy as CopyAllIcon } from "@mui/icons-material";

import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";

import {
  PanelChrome,
  EntityBadge,
  UIDChip,
  CollectionChips,
  ValidationIndicator,
  DefinitionDisplay,
  MethodDefinitionDisplay,
  MethodsPanel,
} from "../shared";
import { panelTabSx } from "../shared/styles";
import { useEntityDefinitiveFactCollection } from "../hooks/useCollections";
import { useEntityFacts } from "../hooks/useEntityFacts";
import { LibraryEditButton } from "../shared/LibraryEditButton";

import { EntityRefList } from "../shared/EntityRefList";
import { OtherRelations } from "../shared/OtherRelations";
import { NamesSection } from "../shared/CommonSections";
import { retrieveIndividualModel } from "../../../CCClient.js";

import IndividualSection from "./IndividualSection";
import { CLASSIFICATION } from "@relica/types";

const IndividualDetails: React.FC = () => {
  const [selectedNode, setSelectedNode] = useStore("selectedNode");
  const [activeTab, setActiveTab] = useState(0);

  const { isLoading, error, data } = useQuery({
    queryKey: ["individualModel", selectedNode],
    queryFn: () =>
      selectedNode
        ? retrieveIndividualModel(selectedNode).then((res) => res)
        : Promise.resolve(null),
    enabled: !!selectedNode, // This disables the query if selectedNode is null
  });

  // Handle close functionality
  const handleClose = () => {
    setSelectedNode(null);
  };

  // Collection management for definitive fact
  const { data: definitiveFactCollection } =
    useEntityDefinitiveFactCollection(selectedNode);

  // Fetch all related facts for the Facts tab
  const { data: entityFacts } = useEntityFacts(selectedNode);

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
      <PanelChrome title="Individual Details" onClose={handleClose}>
        <Box sx={{ display: "flex", justifyContent: "center", p: 2 }}>
          <ValidationIndicator status="warning" message="No entity selected" />
        </Box>
      </PanelChrome>
    );
  }

  if (isLoading) {
    return (
      <PanelChrome title="Individual Details" onClose={handleClose}>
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
      <PanelChrome title="Individual Details" onClose={handleClose}>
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

  if (!data) {
    return (
      <PanelChrome title="Individual Details" onClose={handleClose}>
        <Box sx={{ display: "flex", justifyContent: "center", p: 2 }}>
          <ValidationIndicator
            status="warning"
            message="No data returned for this entity"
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
    classifiers,
    names,
    facts: modelFacts,
  } = data;

  // Prefer fetched facts over model facts (individual models don't include facts)
  const facts =
    entityFacts && entityFacts.length > 0 ? entityFacts : modelFacts;

  // Its kinds as named links (#1227).
  const classComp = <EntityRefList title="Classified as" refs={classifiers} />;

  // The category's section; role and anything individuals have none (#1226).
  const catComp = <IndividualSection data={data} />;
  // Extract definitions from 1225 classification facts where this entity is the subject
  const definitionFacts = facts
    ? facts
        .filter(
          (f: any) =>
            f.lh_object_uid === uid &&
            f.rel_type_uid === CLASSIFICATION &&
            (f.partial_definition || f.full_definition),
        )
        .map((f: any) => ({
          fact_uid: f.fact_uid,
          partial_definition: f.partial_definition || "",
          full_definition: f.full_definition || "",
        }))
    : [];

  const pushDataToClipboard = async () => {
    try {
      // Enhanced copy functionality - multiple formats
      const copyData = {
        entity: {
          uid,
          name,
          nature: nature || "individual",
          category,
        },
        metadata: {
          classifiers,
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

  // Create entity object for EntityBadge
  const entity = {
    uid,
    name,
    nature: nature || "individual", // Default to 'individual' since this is IndividualDetails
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
        <LibraryEditButton
          key="library"
          uid={uid}
          name={name}
          nature="individual"
          parents={classifiers ?? []}
        />,
        <IconButton
          key="copy"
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

          {classComp}

          {/* Method Definition (structured view) */}
          {data.methodDefinition && (
            <MethodDefinitionDisplay
              name={data.methodDefinition.name}
              factUid={data.methodDefinition.factUid}
              parsedDefinition={{
                dsl: data.methodDefinition.dsl,
                params: data.methodDefinition.params,
                returns: data.methodDefinition.returns,
                description: data.methodDefinition.description,
              }}
            />
          )}

          {/* Standard definitions (non-method individuals); the display
              has its own "Definition" header (#1227). */}
          {!data.methodDefinition && definitionFacts.length > 0 && (
            <DefinitionDisplay definitions={definitionFacts} editable={false} />
          )}

          <NamesSection names={names} />

          {catComp}
          <OtherRelations relations={data.other_relations} />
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
    </PanelChrome>
  );
};

export default IndividualDetails;
