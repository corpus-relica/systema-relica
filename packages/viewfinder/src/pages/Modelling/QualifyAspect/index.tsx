import * as React from "react";
import {
  Box,
  Typography,
  Paper,
  TextField,
  Button,
  List,
  ListItem,
  ListItemText,
  ListItemSecondaryAction,
  IconButton,
  Alert,
  CircularProgress,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  DialogContentText,
  Grid,
} from "@mui/material";
import {
  Search as SearchIcon,
  Delete as DeleteIcon,
  Add as AddIcon,
  Save as SaveIcon,
  Cancel as CancelIcon,
} from "@mui/icons-material";
import { FactActions, PortalUserActions } from "@relica/websocket-contracts";
import { portalWs } from "../../../socket";

const ASPECT_UID = 790229; // Base aspect UID for search

interface Qualification {
  fact_uid: number;
  lh_object_uid: number;
  lh_object_name: string;
  rel_type_uid: number;
  rel_type_name: string;
  rh_object_uid: number;
  rh_object_name: string;
  partial_definition?: string;
}

interface QualifyAspectProps {
  handleOpen: (key: string, setFieldValue: any, filter?: number) => void;
  handleClose: (res: any) => void;
  collection: { uid: number; name: string };
}

const QualifyAspect: React.FC<QualifyAspectProps> = ({
  handleOpen,
  handleClose,
  collection,
}) => {
  // State management
  const [selectedAspect, setSelectedAspect] = React.useState<{
    uid: number | null;
    name: string;
  }>({
    uid: null,
    name: "",
  });
  const [qualifications, setQualifications] = React.useState<Qualification[]>(
    []
  );
  const [isLoadingQualifications, setIsLoadingQualifications] =
    React.useState(false);
  const [isAddingNew, setIsAddingNew] = React.useState(false);
  const [newQualificationValue, setNewQualificationValue] = React.useState("");
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = React.useState(false);
  const [qualificationToDelete, setQualificationToDelete] =
    React.useState<Qualification | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  // Clear messages after timeout
  React.useEffect(() => {
    if (error) {
      const timer = setTimeout(() => setError(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [error]);

  React.useEffect(() => {
    if (success) {
      const timer = setTimeout(() => setSuccess(null), 3000);
      return () => clearTimeout(timer);
    }
  }, [success]);

  // Fetch qualifications when aspect is selected
  React.useEffect(() => {
    const fetchQualifications = async () => {
      if (!selectedAspect.uid) {
        setQualifications([]);
        return;
      }

      setIsLoadingQualifications(true);
      setError(null);

      try {
        const result = await portalWs.sendRequest(
          FactActions.GET_QUALIFICATIONS,
          {
            uid: selectedAspect.uid,
          }
        );

        if (result && Array.isArray(result)) {
          setQualifications(result);
        } else {
          setQualifications([]);
        }
      } catch (err) {
        console.error("Failed to fetch qualifications:", err);
        setError("Failed to fetch qualifications");
        setQualifications([]);
      } finally {
        setIsLoadingQualifications(false);
      }
    };

    fetchQualifications();
  }, [selectedAspect.uid]);

  // Handle aspect selection from fact-search-ui
  const handleAspectSelection = () => {
    const setFieldValue = (key: string, res: any) => {
      if (res && res.lh_object_uid && res.lh_object_name) {
        setSelectedAspect({
          uid: res.lh_object_uid,
          name: res.lh_object_name,
        });
      }
    };
    handleOpen("aspect", setFieldValue, ASPECT_UID);
  };

  // Handle adding new qualification
  const handleAddQualification = async () => {
    if (!selectedAspect.uid || !newQualificationValue.trim()) {
      setError("Please enter a qualification value");
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      // Create a new qualification entity first
      // For now, we'll use a temporary approach - in production, this should
      // go through proper entity creation
      const tempQualificationUid = 1; //Date.now(); // Temporary UID generation

      const factData = {
        lh_object_uid: tempQualificationUid,
        lh_object_name: newQualificationValue,
        rel_type_uid: 1726, // Qualification relation
        rel_type_name: "is a qualification of",
        rh_object_uid: selectedAspect.uid,
        rh_object_name: selectedAspect.name,
        collection_uid: collection.uid,
        collection_name: collection.name,
        partial_definition: `${newQualificationValue} qualifies ${selectedAspect.name}`,
      };

      const result = await portalWs.sendRequest(
        FactActions.SUBMIT_FACT,
        factData
      );

      if (result && result.fact_uid) {
        setSuccess("Qualification added successfully");
        setNewQualificationValue("");
        setIsAddingNew(false);

        // Refresh qualifications list
        const refreshResult = await portalWs.sendRequest(
          FactActions.GET_QUALIFICATIONS,
          {
            uid: selectedAspect.uid,
          }
        );
        if (refreshResult && Array.isArray(refreshResult)) {
          setQualifications(refreshResult);
        }
      }
    } catch (err) {
      console.error("Failed to add qualification:", err);
      setError("Failed to add qualification");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle delete confirmation
  const handleDeleteClick = (qualification: Qualification) => {
    setQualificationToDelete(qualification);
    setDeleteConfirmOpen(true);
  };

  // Handle actual deletion
  const handleDeleteConfirm = async () => {
    if (!qualificationToDelete || !selectedAspect.uid) return;

    setDeleteConfirmOpen(false);
    setError(null);

    try {
      await portalWs.sendRequest(PortalUserActions.DELETE_FACT, {
        uid: qualificationToDelete.fact_uid,
      });

      setSuccess("Qualification deleted successfully");

      // Refresh qualifications list
      const refreshResult = await portalWs.sendRequest(
        FactActions.GET_QUALIFICATIONS,
        {
          uid: selectedAspect.uid,
        }
      );
      if (refreshResult && Array.isArray(refreshResult)) {
        setQualifications(refreshResult);
      }
    } catch (err) {
      console.error("Failed to delete qualification:", err);
      setError("Failed to delete qualification");
    } finally {
      setQualificationToDelete(null);
    }
  };

  return (
    <Box>
      <Typography variant="h5" component="h2" gutterBottom>
        Qualify Aspect
      </Typography>
      <Typography variant="body2" color="text.secondary" paragraph>
        Manage qualifications for aspect entities
      </Typography>
      <Typography
        variant="caption"
        display="block"
        sx={{ mb: 2, fontStyle: "italic" }}
      >
        Instructions: Select an aspect to view and manage its qualifications.
        You can add new qualifications or remove existing ones.
      </Typography>

      <Grid container spacing={3}>
        <Grid item xs={12} md={8}>
          <Paper sx={{ p: 3, mb: 2 }}>
            <Typography variant="h6" gutterBottom>
              Aspect Selection
            </Typography>

            {/* Aspect Selector */}
            <Box sx={{ mb: 3 }}>
              <Typography variant="body2" color="text.secondary" gutterBottom>
                Select Aspect
              </Typography>
              <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
                <TextField
                  size="small"
                  placeholder="UID"
                  value={selectedAspect.uid || ""}
                  sx={{ width: "100px" }}
                  disabled
                />
                <TextField
                  size="small"
                  placeholder="Select an aspect to qualify"
                  value={selectedAspect.name}
                  sx={{ flexGrow: 1 }}
                  disabled
                />
                <IconButton
                  aria-label="search"
                  size="small"
                  onClick={handleAspectSelection}
                  sx={{
                    border: 1,
                    borderColor: "divider",
                    "&:hover": { borderColor: "primary.main" },
                  }}
                >
                  <SearchIcon fontSize="inherit" />
                </IconButton>
              </Box>
              <Typography
                variant="caption"
                color="text.secondary"
                display="block"
                sx={{ mt: 1 }}
              >
                Choose an aspect entity to manage its qualifications
              </Typography>
            </Box>

            {/* Qualifications List */}
            {selectedAspect.uid && (
              <>
                <Typography variant="h6" gutterBottom sx={{ mt: 3 }}>
                  Qualifications
                </Typography>

                {isLoadingQualifications ? (
                  <Box sx={{ display: "flex", justifyContent: "center", p: 3 }}>
                    <CircularProgress />
                  </Box>
                ) : (
                  <>
                    <List>
                      {qualifications.map((qual) => (
                        <ListItem key={qual.fact_uid}>
                          <ListItemText
                            primary={qual.lh_object_name}
                            secondary={`UID: ${qual.lh_object_uid} | Fact: ${qual.fact_uid}`}
                          />
                          <ListItemSecondaryAction>
                            <IconButton
                              edge="end"
                              aria-label="delete"
                              onClick={() => handleDeleteClick(qual)}
                              color="error"
                            >
                              <DeleteIcon />
                            </IconButton>
                          </ListItemSecondaryAction>
                        </ListItem>
                      ))}
                      {qualifications.length === 0 && (
                        <ListItem>
                          <ListItemText
                            primary="No qualifications found"
                            secondary="Add a qualification to get started"
                          />
                        </ListItem>
                      )}
                    </List>

                    {/* Add New Qualification */}
                    {isAddingNew ? (
                      <Box
                        sx={{
                          mt: 2,
                          p: 2,
                          border: 1,
                          borderColor: "divider",
                          borderRadius: 1,
                        }}
                      >
                        <Typography variant="subtitle2" gutterBottom>
                          New Qualification
                        </Typography>
                        <Box
                          sx={{ display: "flex", gap: 1, alignItems: "center" }}
                        >
                          <TextField
                            size="small"
                            fullWidth
                            placeholder="Enter qualification value"
                            value={newQualificationValue}
                            onChange={(e) =>
                              setNewQualificationValue(e.target.value)
                            }
                            disabled={isSubmitting}
                            autoFocus
                          />
                          <IconButton
                            color="primary"
                            onClick={handleAddQualification}
                            disabled={
                              isSubmitting || !newQualificationValue.trim()
                            }
                          >
                            {isSubmitting ? (
                              <CircularProgress size={20} />
                            ) : (
                              <SaveIcon />
                            )}
                          </IconButton>
                          <IconButton
                            color="default"
                            onClick={() => {
                              setIsAddingNew(false);
                              setNewQualificationValue("");
                            }}
                            disabled={isSubmitting}
                          >
                            <CancelIcon />
                          </IconButton>
                        </Box>
                      </Box>
                    ) : (
                      <Button
                        variant="outlined"
                        startIcon={<AddIcon />}
                        onClick={() => setIsAddingNew(true)}
                        sx={{ mt: 2 }}
                        fullWidth
                      >
                        Add Qualification
                      </Button>
                    )}
                  </>
                )}
              </>
            )}
          </Paper>

          {/* Status Messages */}
          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          )}
          {success && (
            <Alert severity="success" sx={{ mb: 2 }}>
              {success}
            </Alert>
          )}
        </Grid>

        <Grid item xs={12} md={4}>
          <Paper sx={{ p: 2 }}>
            <Typography variant="h6" gutterBottom>
              Information
            </Typography>
            <Typography variant="body2" color="text.secondary" paragraph>
              This form allows you to manage qualifications for aspect entities.
            </Typography>
            <Typography variant="body2" color="text.secondary" paragraph>
              Qualifications use the 1726 relation type to qualify aspects with
              specific values or properties.
            </Typography>
            {collection.uid > 0 && (
              <Typography variant="caption" color="primary">
                Facts will be created in collection: {collection.name}
              </Typography>
            )}
          </Paper>
        </Grid>
      </Grid>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={deleteConfirmOpen}
        onClose={() => setDeleteConfirmOpen(false)}
      >
        <DialogTitle>Delete Qualification</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Are you sure you want to delete the qualification "
            {qualificationToDelete?.lh_object_name}"? This action cannot be
            undone.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteConfirmOpen(false)}>Cancel</Button>
          <Button onClick={handleDeleteConfirm} color="error" autoFocus>
            Delete
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default QualifyAspect;
