import React, { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import Box from "@mui/material/Box";
import InputLabel from "@mui/material/InputLabel";
import MenuItem from "@mui/material/MenuItem";
import FormControl from "@mui/material/FormControl";
import Divider from "@mui/material/Divider";
import Select, { SelectChangeEvent } from "@mui/material/Select";
import { Card, CardContent, Typography, Paper } from "@mui/material";
import { portalWs } from "../../socket";
import { EntityActions } from "@relica/websocket-contracts";
import { useStores } from "../../context/RootStoreContext";
import { useFactSearchUIFunctions } from "../../hooks/useFactSearchUIFunctions";
import { getDefaultCollectionForFact } from "../../utils/defaultCollectionUtils";
// ------------------------------------------------------------
// Import new forms
import KindOfPhysicalObjectForm from "./kinds/KindOfPhysicalObjectForm";
import KindOfAspectForm from "./kinds/KindOfAspectForm";
import KindOfRoleForm from "./kinds/KindOfRoleForm";
import KindOfRelationForm from "./kinds/KindOfRelationForm";
import KindOfOccurrenceForm from "./kinds/KindOfOccurrenceForm";
import IndividualPhysicalObjectForm from "./individuals/IndividualPhysicalObjectForm";
import IndividualAspectForm from "./individuals/IndividualAspectForm";
import IndividualRoleForm from "./individuals/IndividualRoleForm";
import IndividualRelationForm from "./individuals/IndividualRelationForm";
import IndividualOccurrenceForm from "./individuals/IndividualOccurrenceForm";

// Legacy forms
import CreateTemporalEntity from "./CreateTemporalEntity";
import CreateBinaryFact from "./CreateBinaryFact";
import ClassifyIndividual from "./ClassifyIndividual";
import QualifyInformation from "./QualifyInformation";
import CreateDate from "./CreateDate";
import CreateAspect from "./CreateAspect";
import CreateRole from "./CreateRole";
import PhysicalObject from "./definition";
import CreateRelation from "./CreateRelation";
import CreateOccurrence from "./CreateOccurrence";

// Qualification management
import QualifyAspect from "./QualifyAspect";

import XXX from "@relica/fact-search-ui";
import Button from "@mui/material/Button";
import Modal from "@mui/material/Modal";

export default function BasicSelect() {
  const [form, setForm] = useState("");
  const [collection, setCollection] = useState({ uid: 0, name: "None" });
  const [open, setOpen] = useState(false);
  const [sfv, setSfv] = useState<(key: string, res: any) => void>(() => {});
  const [filter, setFilter] = useState<number>(0);
  const [filterText, setFilterText] = useState<string>("");
  const [openKey, setOpenKey] = useState("");

  // Get authentication token from store
  const rootStore = useStores();
  const authToken = rootStore.authStore.token;

  const {
    isPending,
    isError,
    data: collectionItems,
    error,
  } = useQuery({
    queryKey: ["collections"],
    queryFn: async () => {
      try {
        // Use WebSocket to get collections via Portal
        console.log("Fetching collections via WebSocket...");
        const result = await portalWs.sendRequest(
          EntityActions.COLLECTIONS_GET,
          {}
        );
        console.log("Collections fetched via WebSocket:", result);
        return result;
      } catch (error) {
        console.error("Failed to fetch collections via WebSocket:", error);
        throw error;
      }
    },
  });

  // Load default collection when collections are available
  useEffect(() => {
    const loadDefaultCollection = async () => {
      if (!collectionItems || !rootStore.authStore.userId) return;

      try {
        const defaultCollection = await getDefaultCollectionForFact(
          rootStore.authStore.userId,
          rootStore.environmentId
        );

        if (defaultCollection) {
          console.log("Setting default collection:", defaultCollection);
          setCollection({
            uid: defaultCollection.uid,
            name: defaultCollection.name,
          });
        } else {
          console.log(
            "No default collection configured or collection not found"
          );
        }
      } catch (error) {
        console.error("Error loading default collection:", error);
        // Keep current collection selection (fallback gracefully)
      }
    };

    loadDefaultCollection();
  }, [collectionItems, rootStore.authStore.userId, rootStore.environmentId]);

  // console.log("COLLECTION ITEMS:");
  // console.log(collectionItems);
  // console.log(isPending, isError, error);
  // console.log("-----------------");

  const handleChange = (event: SelectChangeEvent) => {
    console.log(event.target.value);
    setForm(event.target.value as string);
  };

  const handleCollectionChange = (event: SelectChangeEvent) => {
    const uid = event.target.value;
    if (uid === 0) {
      setCollection({ uid: 0, name: "None" });
      return;
    }
    const name = collectionItems.find((item: any) => item.uid === uid).name;
    setCollection({ uid: event.target.value, name: name });
  };

  const handleOpen = (key: string, setFieldValue: any, filter: number = 0, textFilter: string = "") => {
    filter !== 730000 ? setFilter(filter) : setFilter(0);
    setFilterText(textFilter);
    setSfv(() => (key, res) => {
      setFieldValue(key, res);
    });
    setOpenKey(key);
    setOpen(true);
  };

  const handleClose = (res: any) => {
    console.log(res);

    setFilter(0);
    setFilterText("");
    if (
      res &&
      res.lh_object_uid &&
      res.lh_object_name &&
      res.rel_type_uid &&
      res.rel_type_name &&
      res.rh_object_uid &&
      res.rh_object_name
    ) {
      if (sfv && openKey) {
        console.log("Setting field value", openKey, res);
        sfv(openKey, res);
      }
    }
    setSfv(() => {});
    setOpenKey("");
    setOpen(false);
  };

  let element;
  switch (form) {
    // New Kind forms
    case "kind-physical-object":
      element = (
        <KindOfPhysicalObjectForm
          handleOpen={handleOpen}
          handleClose={handleClose}
          collection={collection}
        />
      );
      break;
    case "kind-aspect":
      element = (
        <KindOfAspectForm
          handleOpen={handleOpen}
          handleClose={handleClose}
          collection={collection}
        />
      );
      break;
    case "kind-role":
      element = (
        <KindOfRoleForm
          handleOpen={handleOpen}
          handleClose={handleClose}
          collection={collection}
        />
      );
      break;
    case "kind-relation":
      element = (
        <KindOfRelationForm
          handleOpen={handleOpen}
          handleClose={handleClose}
          collection={collection}
        />
      );
      break;
    case "kind-occurrence":
      element = (
        <KindOfOccurrenceForm
          handleOpen={handleOpen}
          handleClose={handleClose}
          collection={collection}
        />
      );
      break;
    
    // New Individual forms
    case "individual-physical-object":
      element = (
        <IndividualPhysicalObjectForm
          handleOpen={handleOpen}
          handleClose={handleClose}
          collection={collection}
        />
      );
      break;
    case "individual-aspect":
      element = (
        <IndividualAspectForm
          handleOpen={handleOpen}
          handleClose={handleClose}
          collection={collection}
        />
      );
      break;
    case "individual-role":
      element = (
        <IndividualRoleForm
          handleOpen={handleOpen}
          handleClose={handleClose}
          collection={collection}
        />
      );
      break;
    case "individual-relation":
      element = (
        <IndividualRelationForm
          handleOpen={handleOpen}
          handleClose={handleClose}
          collection={collection}
        />
      );
      break;
    case "individual-occurrence":
      element = (
        <IndividualOccurrenceForm
          handleOpen={handleOpen}
          handleClose={handleClose}
          collection={collection}
        />
      );
      break;
    
    // Legacy forms
    case "dmpo":
      element = (
        <PhysicalObject
          handleOpen={handleOpen}
          handleClose={handleClose}
          collection={collection}
        />
      );
      break;
    case "create aspect":
      element = (
        <CreateAspect
          handleOpen={handleOpen}
          handleClose={handleClose}
          collection={collection}
        />
      );
      break;
    case "create role":
      element = (
        <CreateRole
          handleOpen={handleOpen}
          handleClose={handleClose}
          collection={collection}
        />
      );
      break;
    case "create relation":
      element = (
        <CreateRelation
          handleOpen={handleOpen}
          handleClose={handleClose}
          collection={collection}
        />
      );
      break;
    case "create occurrence":
      element = (
        <CreateOccurrence
          handleOpen={handleOpen}
          handleClose={handleClose}
          collection={collection}
        />
      );
      break;
    case "create binary fact":
      element = (
        <CreateBinaryFact
          handleOpen={handleOpen}
          handleClose={handleClose}
          collection={collection}
        />
      );
      break;
    case "classify individual":
      element = (
        <ClassifyIndividual
          handleOpen={handleOpen}
          handleClose={handleClose}
          collection={collection}
        />
      );
      break;
    case "qualify-information":
      element = (
        <QualifyInformation
          handleOpen={handleOpen}
          handleClose={handleClose}
          collection={collection}
        />
      );
      break;
    case "create date":
      element = (
        <CreateDate
          handleOpen={handleOpen}
          handleClose={handleClose}
          collection={collection}
        />
      );
      break;
    case "create temporal entity":
      element = (
        <CreateTemporalEntity
          handleOpen={handleOpen}
          handleClose={handleClose}
          collection={collection}
        />
      );
      break;
    case "qualify-aspect":
      element = (
        <QualifyAspect
          handleOpen={handleOpen}
          handleClose={handleClose}
          collection={collection}
        />
      );
      break;
    default:
      element = <div>DEFAULT</div>;
  }

  useEffect(() => {
    console.log("FORM: ", form);
  }, [form]);

  // All fact-search-ui WebSocket functions with consolidated validation logic
  const { executeSearch, executeUidSearch, getCollections } = useFactSearchUIFunctions(portalWs);

  return (
    <>
      <Modal
        open={open}
        onClose={() => {
          handleClose(null);
        }}
        aria-labelledby="modal-modal-title"
        aria-describedby="modal-modal-description"
      >
        <Box
          sx={{
            bgcolor: "gray",
            border: "2px solid #000",
            p: 2,
          }}
        >
          <XXX
            mode={filter ? "constrained" : "search"}
            constraintUID={filter || undefined}
            constraintLabel={
              filter ? `Constrained to UID: ${filter}` : undefined
            }
            initialQuery={filterText}
            showModeToggle={!filter}
            callback={(res: any) => {
              handleClose(res);
            }}
            token={authToken}
            executeSearch={executeSearch}
            executeUidSearch={executeUidSearch}
            getCollections={getCollections}
          />
          <Button
            onClick={() => {
              handleClose(null);
            }}
          >
            Close
          </Button>
        </Box>
      </Modal>
      <Box sx={{ p: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          Modelling
        </Typography>

        <Card sx={{ mb: 3 }}>
          <CardContent>
            <Typography variant="h6" gutterBottom>
              Configuration
            </Typography>
            <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <FormControl fullWidth>
                <InputLabel id="workflow-select-label">Workflow</InputLabel>
                <Select
                  labelId="workflow-select-label"
                  id="workflow-select"
                  value={form}
                  label="Workflow"
                  onChange={handleChange}
                >
                  {/* New Kind Forms */}
                  <MenuItem disabled style={{ opacity: 1 }}>
                    <Typography variant="caption" color="primary">
                      — Define Kinds (Types) —
                    </Typography>
                  </MenuItem>
                  <MenuItem value={"kind-physical-object"}>
                    Kind of Physical Object
                  </MenuItem>
                  <MenuItem value={"kind-aspect"}>
                    Kind of Aspect
                  </MenuItem>
                  <MenuItem value={"kind-role"}>
                    Kind of Role
                  </MenuItem>
                  <MenuItem value={"kind-relation"}>
                    Kind of Relation
                  </MenuItem>
                  <MenuItem value={"kind-occurrence"}>
                    Kind of Occurrence
                  </MenuItem>
                  
                  <Divider />
                  
                  {/* New Individual Forms */}
                  <MenuItem disabled style={{ opacity: 1 }}>
                    <Typography variant="caption" color="secondary">
                      — Create Individuals (Instances) —
                    </Typography>
                  </MenuItem>
                  <MenuItem value={"individual-physical-object"}>
                    Individual Physical Object
                  </MenuItem>
                  <MenuItem value={"individual-aspect"}>
                    Individual Aspect
                  </MenuItem>
                  <MenuItem value={"individual-role"}>
                    Individual Role (Rare)
                  </MenuItem>
                  <MenuItem value={"individual-relation"}>
                    Individual Relation
                  </MenuItem>
                  <MenuItem value={"individual-occurrence"}>
                    Individual Occurrence
                  </MenuItem>
                  
                  <Divider />
                  
                  {/* Legacy Forms */}
                  <MenuItem disabled style={{ opacity: 1 }}>
                    <Typography variant="caption" color="text.secondary">
                      — Legacy Forms —
                    </Typography>
                  </MenuItem>
                  <MenuItem value={"dmpo"}>
                    Definition Model - Physical Object
                  </MenuItem>
                  <MenuItem value={"create aspect"}>Create Aspect</MenuItem>
                  <MenuItem value={"create role"}>Create Role</MenuItem>
                  <MenuItem value={"create relation"}>Create Relation</MenuItem>
                  <MenuItem value={"create occurrence"}>
                    Create Occurrence
                  </MenuItem>
                  <Divider />
                  <MenuItem value={"classify individual"}>
                    Classify Individual
                  </MenuItem>
                  <Divider />
                  <MenuItem value={"qualify-information"}>
                    Qualify Information
                  </MenuItem>
                  <MenuItem value={"qualify-aspect"}>
                    Qualify Aspect
                  </MenuItem>
                  <Divider />
                  <MenuItem value={"create binary fact"}>
                    Create Binary Fact
                  </MenuItem>
                  <Divider />
                  <MenuItem value={"create date"}>Create Date</MenuItem>
                  <MenuItem value={"create temporal entity"}>
                    Create Temporal Entity
                  </MenuItem>
                </Select>
              </FormControl>

              <FormControl fullWidth>
                <InputLabel id="collection-select-label">
                  Collection of Facts
                </InputLabel>
                <Select
                  labelId="collection-select-label"
                  id="collection-select"
                  value={collection.uid + ""}
                  label="Collection of Facts"
                  onChange={handleCollectionChange}
                >
                  {collectionItems &&
                    collectionItems
                      .concat([{ name: "None", uid: 0 }])
                      .map((item: any) => (
                        <MenuItem key={item.uid} value={item.uid}>
                          {item.name}
                        </MenuItem>
                      ))}
                </Select>
              </FormControl>
            </Box>
          </CardContent>
        </Card>

        {form && (
          <Card>
            <CardContent>{element}</CardContent>
          </Card>
        )}
      </Box>
    </>
  );
}
