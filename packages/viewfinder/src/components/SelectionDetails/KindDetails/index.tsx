import React, { useState, useEffect } from "react";
import { useStore } from "react-admin";
import { useQuery } from "@tanstack/react-query";

import { retrieveKindModel } from "../../../CCClient.js";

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
import { LibraryEditButton } from "../shared/LibraryEditButton";

import { EntityRefList } from "../shared/EntityRefList";
import { OtherRelations } from "../shared/OtherRelations";
import { KindMembers, NamesSection } from "../shared/CommonSections";

import KindSections from "./KindSections";
import RelationUsages from "./RelationUsages";
import { CLASSIFICATION, QUALIFICATION, SPECIALIZATION } from "@relica/types";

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
    names,
    facts: modelFacts,
  } = data;

  // Prefer fetched facts over model facts
  const facts =
    entityFacts && entityFacts.length > 0 ? entityFacts : modelFacts;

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
            f.lh_object_uid === uid &&
            // A value's definitions are on its 1726 facts (#1227).
            [SPECIALIZATION, CLASSIFICATION, QUALIFICATION].includes(
              f.rel_type_uid,
            ) &&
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
          fact_uid: null,
          full_definition: def,
          partial_definition: "",
        }));

  const defsComp = (
    <DefinitionDisplay definitions={displayDefs} editable={false} />
  );
  // Supertypes as named links (#1227). A value (#1156) has none: what it
  // is a value of is in its value section.
  const specComp =
    nature === "qualification" ? null : (
      <EntityRefList title="Supertypes" refs={supertypes} />
    );

  // The category's section and the kind's values; a value gets only its
  // value section, whatever its category (#1226).
  const catComp = <KindSections data={data} />;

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
          names: (names ?? []).map((n: any) => n.name),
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
        <LibraryEditButton
          key="library"
          uid={uid}
          name={name}
          nature="kind"
          parents={supertypes ?? []}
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

          <NamesSection names={names} category={category} />

          {defsComp}
          {catComp}

          <KindMembers {...data} />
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

      {/* Usages Tab (#948) — facts USING this relation kind as predicate */}
      {activeTab === 4 && isRelation && <RelationUsages uid={uid} />}
    </PanelChrome>
  );
};

export default KindDetails;
