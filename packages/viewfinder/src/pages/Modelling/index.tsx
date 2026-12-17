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
import type { Uid } from "@relica/types";
import {
  initialCollection,
  writableCollectionsOf,
  type WritableCollection,
} from "./writableCollections";
import { PickerKind, PickerOptions, pickerSettings } from "./pickerSettings";
// ------------------------------------------------------------
// Import new forms
import KindOfPhysicalObjectForm from "./kinds/KindOfPhysicalObjectForm";
import KindOfAspectForm from "./kinds/KindOfAspectForm";
import KindOfRoleForm from "./kinds/KindOfRoleForm";
import KindOfRelationForm from "./kinds/KindOfRelationForm";
import KindOfOccurrenceForm from "./kinds/KindOfOccurrenceForm";
import KindOfStateForm from "./kinds/KindOfStateForm";
import KindOfInformationForm from "./kinds/KindOfInformationForm";
import IndividualPhysicalObjectForm from "./individuals/IndividualPhysicalObjectForm";
import IndividualAspectForm from "./individuals/IndividualAspectForm";
import IndividualOccurrenceForm from "./individuals/IndividualOccurrenceForm";
import IndividualStateForm from "./individuals/IndividualStateForm";

// Other forms
import CreateTemporalEntity from "./CreateTemporalEntity";
import CreateBinaryFact from "./CreateBinaryFact";
import QualifyInformation from "./QualifyInformation";
import InformationForm from "./Information";
import CreateDate from "./CreateDate";
import AddName from "./AddName";

// Qualification management
import QualifyAspect from "./QualifyAspect";

import XXX from "@relica/fact-search-ui";
import Button from "@mui/material/Button";
import Modal from "@mui/material/Modal";

export default function BasicSelect() {
  const [form, setForm] = useState("");
  // Null until one is chosen; the forms only ever write to a collection the
  // caller may write to, never global (#1102)
  const [collection, setCollection] = useState<WritableCollection | null>(null);
  const [open, setOpen] = useState(false);
  const [sfv, setSfv] = useState<(key: string, res: any) => void>(() => {});
  const [filter, setFilter] = useState<Uid | null>(null);
  const [picker, setPicker] = useState<PickerKind>("kinds");
  const [exclude, setExclude] = useState<Uid[]>([]);
  const [withoutValues, setWithoutValues] = useState(false);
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
          {},
        );
        console.log("Collections fetched via WebSocket:", result);
        return result;
      } catch (error) {
        console.error("Failed to fetch collections via WebSocket:", error);
        throw error;
      }
    },
  });

  // Only the collections this caller may write to (#1102)
  const writableCollections = writableCollectionsOf(collectionItems);

  // Preselect the caller's default once the list arrives
  useEffect(() => {
    if (collection) return;
    const initial = initialCollection(writableCollections);
    if (initial) setCollection({ uid: initial.uid, name: initial.name });
  }, [collectionItems]);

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
    const chosen = writableCollections.find((item) => item.uid === uid);
    if (chosen) setCollection({ uid: chosen.uid, name: chosen.name });
  };

  // `filter` restricts the picker to a kind; by default it lists the kind and
  // its subtypes, with `{ picker: "individuals" }` their individuals (#1104),
  // `{ exclude }` leaves other kinds out with their subtypes (#1122), and
  // `{ withoutValues }` leaves the kind's values out (#1123), and
  // `{ picker: "values" }` lists only the kind's values (#1209).
  const handleOpen = (
    key: string,
    setFieldValue: any,
    filter: Uid | null = null,
    textFilter: string = "",
    options: PickerOptions = {},
  ) => {
    setFilter(filter);
    setPicker(options.picker ?? "kinds");
    setExclude(options.exclude ?? []);
    setWithoutValues(options.withoutValues ?? false);
    setFilterText(textFilter);
    setSfv(() => (key: string, res: any) => {
      setFieldValue(key, res);
    });
    setOpenKey(key);
    setOpen(true);
  };

  const handleClose = (res: any) => {
    console.log(res);

    setFilter(null);
    setPicker("kinds");
    setExclude([]);
    setWithoutValues(false);
    setFilterText("");
    // A pick is the thing on the left: a fact row's, or a search:hybrid hit's
    // (#1209), which has no relation or right-hand side.
    if (res && res.lh_object_uid && res.lh_object_name) {
      if (sfv && openKey) {
        console.log("Setting field value", openKey, res);
        sfv(openKey, res);
      }
    }
    setSfv(() => {});
    setOpenKey("");
    setOpen(false);
  };

  // A form writes to the chosen collection, so it is made only once there is
  // one.
  const formFor = (collection: WritableCollection) => {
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
      case "kind-state":
        element = (
          <KindOfStateForm
            handleOpen={handleOpen}
            handleClose={handleClose}
            collection={collection}
          />
        );
        break;
      case "kind-information":
        element = (
          <KindOfInformationForm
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
      case "individual-occurrence":
        element = (
          <IndividualOccurrenceForm
            handleOpen={handleOpen}
            handleClose={handleClose}
            collection={collection}
          />
        );
        break;
      case "individual-state":
        element = (
          <IndividualStateForm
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
      case "information":
        element = (
          <InformationForm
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
      case "add name":
        element = (
          <AddName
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
    return element;
  };

  useEffect(() => {
    console.log("FORM: ", form);
  }, [form]);

  // All fact-search-ui WebSocket functions with consolidated validation logic
  const {
    executeSearch,
    executeHybridSearch,
    executeUidSearch,
    getCollections,
  } = useFactSearchUIFunctions(portalWs);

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
            {...pickerSettings(filter, picker, exclude, withoutValues)}
            // A bounded height lets the results scroll inside the modal;
            // without one the list grows past the screen and is cut off.
            height="75vh"
            initialQuery={filterText}
            callback={(res: any) => {
              handleClose(res);
            }}
            token={authToken}
            executeSearch={executeSearch}
            // A typed term is ranked by search:hybrid (#1209).
            executeHybridSearch={executeHybridSearch}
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
                  <MenuItem value={"kind-aspect"}>Kind of Aspect</MenuItem>
                  <MenuItem value={"kind-role"}>Kind of Role</MenuItem>
                  <MenuItem value={"kind-relation"}>Kind of Relation</MenuItem>
                  <MenuItem value={"kind-occurrence"}>
                    Kind of Occurrence
                  </MenuItem>
                  <MenuItem value={"kind-state"}>Kind of State</MenuItem>
                  <MenuItem value={"kind-information"}>
                    Kind of Information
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
                  <MenuItem value={"individual-occurrence"}>
                    Individual Occurrence
                  </MenuItem>
                  <MenuItem value={"individual-state"}>
                    Individual State
                  </MenuItem>
                  <Divider />
                  <MenuItem value={"information"}>Information</MenuItem>
                  <MenuItem value={"qualify-information"}>
                    Qualify Information
                  </MenuItem>
                  <MenuItem value={"qualify-aspect"}>Qualify Aspect</MenuItem>
                  <Divider />
                  <MenuItem value={"create binary fact"}>
                    Create Binary Fact
                  </MenuItem>
                  <MenuItem value={"add name"}>Add Name</MenuItem>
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
                  value={collection?.uid ?? ""}
                  label="Collection of Facts"
                  onChange={handleCollectionChange}
                >
                  {writableCollections.map((item) => (
                    <MenuItem key={item.uid} value={item.uid}>
                      {item.name}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Box>
          </CardContent>
        </Card>

        {form && collection && (
          <Card>
            <CardContent>{formFor(collection)}</CardContent>
          </Card>
        )}
        {form && collectionItems && writableCollections.length === 0 && (
          <Typography color="error">
            There is no collection you can write facts to.
          </Typography>
        )}
      </Box>
    </>
  );
}
