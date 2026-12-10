import React, { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Box,
  Card,
  CardContent,
  Typography,
  Button,
  List,
  ListItem,
  ListItemText,
  ListItemSecondaryAction,
  IconButton,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Alert,
  Snackbar,
  CircularProgress,
  Chip,
  Tooltip,
  Autocomplete,
  TextField,
  Paper,
} from "@mui/material";
import { Title } from "react-admin";
import AddIcon from "@mui/icons-material/Add";
import EditIcon from "@mui/icons-material/Edit";
import DeleteIcon from "@mui/icons-material/Delete";
import FolderIcon from "@mui/icons-material/Folder";

import { portalWs } from "../../socket";
import { errorMessageOf } from "../../utils/ErrorHandler";
import {
  PortalUserActions,
  EntityActions,
  FactActions,
} from "@relica/websocket-contracts";
import { observer } from "mobx-react-lite";
import { useStores } from "../../context/RootStoreContext";
import { authFetch } from "../../utils/authFetch";
import CreateCollection from "./CreateCollection";
import {
  canDeleteCollection as canDeleteRule,
  canEditCollection as canEditRule,
} from "./collectionRules";
import { isUid, type Uid } from "@relica/types";
import { SHUTTER_API_URL } from "../../utils/shutterUrl";

interface Collection {
  uid: Uid;
  name: string;
  description?: string;
  factCount?: number;
  createdAt?: string;
  // Marked by Portal from the session (#1288)
  isOwned?: boolean;
  isDefault?: boolean;
  // Marked by Archivist (#1312)
  isPublic?: boolean;
}

const Collections: React.FC = () => {
  const [selectedView, setSelectedView] = useState<
    "list" | "create" | "settings"
  >("list");
  const [selectedCollection, setSelectedCollection] =
    useState<Collection | null>(null);
  const [snackbarOpen, setSnackbarOpen] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState("");
  const [snackbarSeverity, setSnackbarSeverity] = useState<"success" | "error">(
    "success",
  );

  // Dialog states
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  // Facts in other collections that use things defined in the one being
  // deleted (#1288); null while unknown
  const [deleteReferences, setDeleteReferences] = useState<number | null>(null);
  // Why Archivist would refuse the delete (#1073): those facts, or things it
  // would cut off from "anything". Nothing confirms past it.
  const [deleteRefusal, setDeleteRefusal] = useState<string | null>(null);
  const [collectionToDelete, setCollectionToDelete] =
    useState<Collection | null>(null);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [collectionToEdit, setCollectionToEdit] = useState<Collection | null>(
    null,
  );
  const [editForm, setEditForm] = useState({ name: "", description: "" });
  const [isUpdatingCollection, setIsUpdatingCollection] = useState(false);
  const [isDeletingCollection, setIsDeletingCollection] = useState(false);

  // Collection preferences
  const [localDefaultCollectionId, setLocalDefaultCollectionId] =
    useState<Uid | null>(null);
  // The saved default (localDefaultCollectionId is also the settings form's pending choice)
  const [savedDefaultCollectionId, setSavedDefaultCollectionId] =
    useState<Uid | null>(null);
  const [isLoadingUserSettings, setIsLoadingUserSettings] = useState(false);

  // Search/filter
  const [searchTerm, setSearchTerm] = useState("");

  const { authStore } = useStores();
  const rootStore = useStores();

  // Fetch collections
  const {
    isPending: isLoadingCollections,
    isError,
    data: collections,
    error,
    refetch: refetchCollections,
  } = useQuery({
    queryKey: ["collections"],
    queryFn: async () => {
      try {
        console.log("Fetching collections via WebSocket...");
        const result = await portalWs.sendRequest(
          PortalUserActions.GET_COLLECTIONS,
          {
            userId: rootStore.authStore.userId,
            environmentId: rootStore.environmentId,
            includeCounts: true,
          },
        );
        console.log("Collections fetched via WebSocket:", result);
        return result as Collection[];
      } catch (error) {
        console.error("Failed to fetch collections via WebSocket:", error);
        throw error;
      }
    },
  });

  // Load user settings for default collection
  useEffect(() => {
    loadUserSettings();
  }, []);

  // Set up real-time fact count updates via WebSocket events
  useEffect(() => {
    const handleFactChange = () => {
      // Refetch collections to update fact counts when facts are created/deleted
      refetchCollections();
    };

    // Listen for fact creation and deletion events
    portalWs.on(FactActions.CREATE, handleFactChange);
    portalWs.on(FactActions.DELETE, handleFactChange);
    portalWs.on(FactActions.SUBMIT_FACT, handleFactChange);
    portalWs.on(FactActions.SUBMIT_BATCH, handleFactChange);

    return () => {
      // Cleanup event listeners
      portalWs.off(FactActions.CREATE, handleFactChange);
      portalWs.off(FactActions.DELETE, handleFactChange);
      portalWs.off(FactActions.SUBMIT_FACT, handleFactChange);
      portalWs.off(FactActions.SUBMIT_BATCH, handleFactChange);
    };
  }, [refetchCollections]);

  // Filter collections based on search term
  const filteredCollections = React.useMemo(() => {
    if (!collections) return [];
    if (!searchTerm) return collections;

    const term = searchTerm.toLowerCase();
    return collections.filter(
      (collection) =>
        collection.name.toLowerCase().includes(term) ||
        (collection.description &&
          collection.description.toLowerCase().includes(term)),
    );
  }, [collections, searchTerm]);

  const showSnackbar = (message: string, severity: "success" | "error") => {
    setSnackbarMessage(message);
    setSnackbarSeverity(severity);
    setSnackbarOpen(true);
  };

  const loadUserSettings = async () => {
    if (!authStore.token) return;

    setIsLoadingUserSettings(true);
    try {
      const response = await authFetch(`${SHUTTER_API_URL}/api/user-settings`);

      if (response.ok) {
        const data = await response.json();
        // Shutter answers the default as text since #29; anything else
        // (an older Shutter's number) reads as none.
        const saved = isUid(data.default_collection_id)
          ? data.default_collection_id
          : null;
        setLocalDefaultCollectionId(saved);
        setSavedDefaultCollectionId(saved);
      } else {
        console.warn("Failed to load user settings:", response.status);
      }
    } catch (error) {
      console.error("Error loading user settings:", error);
    } finally {
      setIsLoadingUserSettings(false);
    }
  };

  const saveCollectionSettings = async () => {
    if (!authStore.token) return;

    try {
      const response = await authFetch(`${SHUTTER_API_URL}/api/user-settings`, {
        method: "PUT",
        body: JSON.stringify({
          default_collection_id: localDefaultCollectionId,
        }),
      });

      if (response.ok) {
        showSnackbar("Collection settings saved successfully", "success");
      } else {
        showSnackbar("Failed to save collection settings", "error");
      }
    } catch (error) {
      console.error("Error saving collection settings:", error);
      showSnackbar("Error saving collection settings", "error");
    }
  };

  const handleDeleteCollection = async (collection: Collection) => {
    setIsDeletingCollection(true);
    try {
      console.log("Deleting collection:", collection);

      // Deletes the collection and all its facts. Archivist decides who may
      // (#1061, #1288): its owner or an admin, never one's own default; and
      // refuses a delete that would leave anything dangling or cut off from
      // "anything" (#1073).
      const result = await portalWs.sendRequest(
        EntityActions.COLLECTION_DELETE,
        { uid: collection.uid },
      );

      console.log("Collection delete result:", result);

      // Build success message with affected fact count
      let successMessage = `Collection "${collection.name}" deleted successfully`;
      if (result.affectedFacts && result.affectedFacts.count > 0) {
        successMessage += ` (${result.affectedFacts.count} facts deleted)`;
      }

      showSnackbar(successMessage, "success");

      refetchCollections();
      setDeleteDialogOpen(false);
      setCollectionToDelete(null);
    } catch (error) {
      console.error("Error deleting collection:", error);
      showSnackbar(
        errorMessageOf(error) || "Failed to delete collection",
        "error",
      );
    } finally {
      setIsDeletingCollection(false);
    }
  };

  // Archivist still decides; these only hide what it would refuse
  // (collectionRules.ts, #1312)
  const caller = {
    isAdmin: authStore.isAdmin === true,
    defaultCollectionId: savedDefaultCollectionId,
  };
  const canDeleteCollection = (collection: Collection) =>
    canDeleteRule(collection, caller);
  const canEditCollection = (collection: Collection) =>
    canEditRule(collection, caller);

  const confirmDeleteCollection = async (collection: Collection) => {
    setCollectionToDelete(collection);
    setDeleteReferences(null);
    setDeleteRefusal(null);
    setDeleteDialogOpen(true);
    try {
      const references = await portalWs.sendRequest(
        EntityActions.COLLECTION_REFERENCES,
        { uid: collection.uid },
      );
      setDeleteReferences(Number(references?.count ?? 0));
      setDeleteRefusal(references?.refusal ?? null);
    } catch (error) {
      // The delete itself refuses if references were missed
      console.warn("Could not check the collection's references:", error);
    }
  };

  const handleEditCollection = (collection: Collection) => {
    setCollectionToEdit(collection);
    setEditForm({
      name: collection.name,
      description: collection.description || "",
    });
    setEditDialogOpen(true);
  };

  const handleSaveEdit = async () => {
    if (!collectionToEdit) return;

    setIsUpdatingCollection(true);
    try {
      console.log("Updating collection:", collectionToEdit.uid, editForm);

      const result = await portalWs.sendRequest(
        EntityActions.COLLECTION_UPDATE,
        {
          uid: collectionToEdit.uid,
          name: editForm.name.trim(),
          description: editForm.description.trim() || undefined,
        },
      );

      console.log("Collection update result:", result);

      // Show success message with fact count if available
      const factCountMessage = result.collection?.updatedFactCount
        ? ` (${result.collection.updatedFactCount} facts updated)`
        : "";

      showSnackbar(
        `Collection "${editForm.name}" updated successfully${factCountMessage}`,
        "success",
      );

      // Refresh collections list to show updated data
      refetchCollections();

      // Close dialog and reset form
      setEditDialogOpen(false);
      setCollectionToEdit(null);
      setEditForm({ name: "", description: "" });
    } catch (error) {
      console.error("Error updating collection:", error);
      showSnackbar(
        errorMessageOf(error) || "Failed to update collection",
        "error",
      );
    } finally {
      setIsUpdatingCollection(false);
    }
  };

  const renderCollectionsList = () => (
    <Card>
      <CardContent>
        <Box
          display="flex"
          justifyContent="space-between"
          alignItems="center"
          mb={2}
        >
          <Typography variant="h6">Your Collections</Typography>
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => setSelectedView("create")}
          >
            Create Collection
          </Button>
        </Box>

        <Typography variant="body2" color="textSecondary" sx={{ mb: 2 }}>
          Manage your collections to organize facts and knowledge modeling work.
        </Typography>

        {/* Search Input */}
        <TextField
          fullWidth
          placeholder="Search collections by name or description..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          sx={{ mb: 3 }}
          size="small"
        />

        {isLoadingCollections ? (
          <Box display="flex" justifyContent="center" p={2}>
            <CircularProgress />
          </Box>
        ) : isError ? (
          <Alert severity="error">
            Failed to load collections. Please try again.
          </Alert>
        ) : !collections || collections.length === 0 ? (
          <Alert severity="info">
            No collections found. Create your first collection to get started.
          </Alert>
        ) : filteredCollections.length === 0 ? (
          <Alert severity="info">
            No collections match your search criteria. Try a different search
            term.
          </Alert>
        ) : (
          <List>
            {filteredCollections.map((collection, index) => (
              <React.Fragment key={collection.uid}>
                <ListItem>
                  <FolderIcon sx={{ mr: 2, color: "primary.main" }} />
                  <ListItemText
                    primary={collection.name}
                    secondary={
                      <Box>
                        {collection.description && (
                          <Typography variant="body2" color="textSecondary">
                            {collection.description}
                          </Typography>
                        )}
                        <Box
                          sx={{
                            display: "flex",
                            gap: 1,
                            alignItems: "center",
                            mt: 0.5,
                          }}
                        >
                          <Chip
                            size="small"
                            label={
                              collection.factCount
                                ? `${collection.factCount} facts`
                                : "0 facts"
                            }
                            color={
                              collection.factCount && collection.factCount > 0
                                ? "primary"
                                : "default"
                            }
                            variant="outlined"
                          />
                          {collection.createdAt && (
                            <Typography variant="caption" color="textSecondary">
                              Created{" "}
                              {new Date(
                                collection.createdAt,
                              ).toLocaleDateString()}
                            </Typography>
                          )}
                          {collection.uid && (
                            <Typography variant="caption" color="textSecondary">
                              ID: {collection.uid}
                            </Typography>
                          )}
                        </Box>
                      </Box>
                    }
                  />
                  <ListItemSecondaryAction>
                    {canEditCollection(collection) && (
                      <Tooltip title="Edit collection">
                        <IconButton
                          edge="end"
                          onClick={() => handleEditCollection(collection)}
                        >
                          <EditIcon />
                        </IconButton>
                      </Tooltip>
                    )}
                    {canDeleteCollection(collection) && (
                      <Tooltip title="Delete collection">
                        <IconButton
                          edge="end"
                          onClick={() => confirmDeleteCollection(collection)}
                          color="error"
                        >
                          <DeleteIcon />
                        </IconButton>
                      </Tooltip>
                    )}
                  </ListItemSecondaryAction>
                </ListItem>
                {index < filteredCollections.length - 1 && <hr />}
              </React.Fragment>
            ))}
          </List>
        )}
      </CardContent>
    </Card>
  );

  const renderCollectionSettings = () => (
    <Card>
      <CardContent>
        <Typography variant="h6" gutterBottom>
          Collection Preferences
        </Typography>
        <Typography variant="body2" color="textSecondary" sx={{ mb: 2 }}>
          Configure default collection settings for newly created facts.
        </Typography>
        <Box display="flex" flexDirection="column" width="50%">
          <Autocomplete
            // Only a collection you own can be your default (#1288)
            options={(collections || []).filter((c) => c.isOwned)}
            getOptionLabel={(option) => option.name}
            value={
              collections?.find((c) => c.uid === localDefaultCollectionId) ||
              null
            }
            onChange={(event, newValue) =>
              setLocalDefaultCollectionId(newValue?.uid ?? null)
            }
            loading={isLoadingCollections || isLoadingUserSettings}
            disabled={isLoadingUserSettings}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Default Collection"
                variant="outlined"
                margin="normal"
                helperText={
                  isLoadingUserSettings
                    ? "Loading user settings..."
                    : "New facts will be automatically added to this collection"
                }
              />
            )}
          />
          <Button
            variant="contained"
            color="primary"
            onClick={saveCollectionSettings}
            sx={{ mt: 2, alignSelf: "flex-start" }}
            disabled={isLoadingUserSettings}
          >
            Save Settings
          </Button>
        </Box>
      </CardContent>
    </Card>
  );

  const renderViewSelector = () => (
    <Card sx={{ mb: 3 }}>
      <CardContent>
        <Box display="flex" gap={1}>
          <Button
            variant={selectedView === "list" ? "contained" : "outlined"}
            onClick={() => setSelectedView("list")}
          >
            Manage Collections
          </Button>
          <Button
            variant={selectedView === "create" ? "contained" : "outlined"}
            onClick={() => setSelectedView("create")}
          >
            Create Collection
          </Button>
          <Button
            variant={selectedView === "settings" ? "contained" : "outlined"}
            onClick={() => setSelectedView("settings")}
          >
            Settings
          </Button>
        </Box>
      </CardContent>
    </Card>
  );

  return (
    <Box>
      <Title title="Collections" />

      {renderViewSelector()}

      {selectedView === "list" && renderCollectionsList()}

      {selectedView === "create" && (
        <Card>
          <CardContent>
            <CreateCollection
              handleOpen={() => {}} // Not used in standalone mode
              handleClose={() => {}} // Not used in standalone mode
              onSuccess={() => {
                setSelectedView("list");
                refetchCollections();
                showSnackbar("Collection created successfully!", "success");
              }}
            />
          </CardContent>
        </Card>
      )}

      {selectedView === "settings" && renderCollectionSettings()}

      {/* Edit Collection Dialog */}
      <Dialog
        open={editDialogOpen}
        onClose={
          isUpdatingCollection ? undefined : () => setEditDialogOpen(false)
        }
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Edit Collection</DialogTitle>
        <DialogContent>
          <TextField
            fullWidth
            label="Collection Name"
            value={editForm.name}
            onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
            margin="normal"
            required
          />
          <TextField
            fullWidth
            label="Description (Optional)"
            value={editForm.description}
            onChange={(e) =>
              setEditForm({ ...editForm, description: e.target.value })
            }
            margin="normal"
            multiline
            rows={3}
          />
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => setEditDialogOpen(false)}
            disabled={isUpdatingCollection}
          >
            Cancel
          </Button>
          <Button
            onClick={handleSaveEdit}
            variant="contained"
            disabled={!editForm.name.trim() || isUpdatingCollection}
            startIcon={
              isUpdatingCollection ? <CircularProgress size={16} /> : undefined
            }
          >
            {isUpdatingCollection ? "Updating..." : "Save Changes"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={deleteDialogOpen}
        onClose={
          isDeletingCollection ? undefined : () => setDeleteDialogOpen(false)
        }
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Delete Collection</DialogTitle>
        <DialogContent>
          <Typography>
            Are you sure you want to delete the collection "
            {collectionToDelete?.name}"?
          </Typography>

          {collectionToDelete?.factCount &&
            collectionToDelete.factCount > 0 && (
              <Alert severity="warning" sx={{ mt: 2, mb: 2 }}>
                <Typography variant="body2">
                  This collection contains{" "}
                  <strong>{collectionToDelete.factCount} facts</strong>.
                </Typography>
                <Typography variant="body2" sx={{ mt: 1 }}>
                  All of these facts will be deleted along with the collection.
                </Typography>
              </Alert>
            )}

          {deleteReferences != null && deleteReferences > 0 && (
            <Alert severity="error" sx={{ mt: 2, mb: 2 }}>
              <Typography variant="body2">
                <strong>
                  {deleteReferences} fact{deleteReferences === 1 ? "" : "s"}
                </strong>{" "}
                in other collections use things defined in this one, so it
                can&apos;t be deleted: they would point at things that no longer
                exist. Remove or move them first.
              </Typography>
            </Alert>
          )}

          {deleteRefusal != null && !deleteReferences && (
            <Alert severity="error" sx={{ mt: 2, mb: 2 }}>
              <Typography variant="body2">
                This collection can&apos;t be deleted. {deleteRefusal}
              </Typography>
            </Alert>
          )}

          <Typography variant="body2" color="textSecondary" sx={{ mt: 2 }}>
            This action cannot be undone. The collection and its facts will be
            permanently removed.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => setDeleteDialogOpen(false)}
            disabled={isDeletingCollection}
          >
            Cancel
          </Button>
          <Button
            onClick={() =>
              collectionToDelete && handleDeleteCollection(collectionToDelete)
            }
            variant="contained"
            color="error"
            disabled={isDeletingCollection || deleteRefusal != null}
            startIcon={
              isDeletingCollection ? <CircularProgress size={16} /> : undefined
            }
          >
            {isDeletingCollection ? "Deleting..." : "Delete Collection"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Snackbar for notifications */}
      <Snackbar
        open={snackbarOpen}
        autoHideDuration={6000}
        onClose={() => setSnackbarOpen(false)}
      >
        <Alert
          onClose={() => setSnackbarOpen(false)}
          severity={snackbarSeverity}
        >
          {snackbarMessage}
        </Alert>
      </Snackbar>
    </Box>
  );
};

export default observer(Collections);
