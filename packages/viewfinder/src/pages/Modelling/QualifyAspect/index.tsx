import * as React from "react";
import { Formik, Form, FormikHelpers } from "formik";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Grid,
  IconButton,
  List,
  ListItem,
  ListItemSecondaryAction,
  ListItemText,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import {
  AutoAwesome as AutoAwesomeIcon,
  Delete as DeleteIcon,
  Search as SearchIcon,
} from "@mui/icons-material";
import { FactActions, PortalUserActions } from "@relica/websocket-contracts";
import { portalWs } from "../../../socket";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import Table from "../ui/Table";
import PreviewCheckNote from "../ui/PreviewCheckNote";
import AutoPreview from "../ui/AutoPreview";
import NewValues from "../ui/NewValues";
import type { PickerOptions } from "../pickerSettings";
import { INFORMATION_AND_ROLES } from "../pickerSettings";
import type { QualifyAspectFormValues } from "../payloads/qualifyAspect";
import { qualifyAspectInitialValues } from "../payloads/qualifyAspect";

/**
 * Qualify Aspect (#1122): the values an aspect kind can take, e.g. black,
 * blue … for colour. Pick a kind of aspect, see its values, add new ones and
 * delete one added by mistake.
 *
 * - The picker leaves out kinds of information (Qualify Information) and
 *   roles (no values); Clarity2 refuses them as well.
 * - New values go through the preview and Clarity2's checks like the other
 *   forms: each becomes `value > 1726 > aspect` with the library's
 *   definition split (docs/dev/modelling-expressions.md).
 * - Listing and deleting stay direct. Archivist refuses deleting a value
 *   that another fact still uses, and the form shows why.
 */

// The picker opens on aspect, without information kinds and roles.
const ASPECT = 790229;

type Values = QualifyAspectFormValues;

interface Qualification {
  fact_uid: number;
  lh_object_uid: number;
  lh_object_name: string;
  rh_object_uid: number;
}

interface QualifyAspectProps {
  handleOpen: (
    key: string,
    setFieldValue: any,
    filter?: number,
    textFilter?: string,
    options?: PickerOptions
  ) => void;
  handleClose: (res: any) => void;
  collection: { uid: number; name: string };
}

/** The aspect's values today, each deletable. */
const AspectValueList = ({
  aspect,
  aspectName,
  version,
}: {
  aspect: number;
  aspectName: string;
  /** Changes after a submit, to list the new values. */
  version: number;
}) => {
  const [rows, setRows] = React.useState<Qualification[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [toDelete, setToDelete] = React.useState<Qualification | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    if (!aspect) {
      setRows([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await portalWs.sendRequest(
        FactActions.GET_QUALIFICATIONS,
        { uid: aspect }
      );
      // Archivist answers the 1726 facts on either side; the aspect's
      // values are the ones that qualify it.
      setRows(
        (Array.isArray(result) ? result : []).filter(
          (q: Qualification) => Number(q.rh_object_uid) === aspect
        )
      );
    } catch (err) {
      console.error("Failed to fetch values:", err);
      setError("Couldn't load the values.");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [aspect]);

  React.useEffect(() => {
    load();
  }, [load, version]);

  const confirmDelete = async () => {
    const value = toDelete;
    setToDelete(null);
    if (!value) return;
    setError(null);
    setNotice(null);
    try {
      await portalWs.sendRequest(PortalUserActions.DELETE_FACT, {
        uid: value.fact_uid,
      });
      setNotice(`Deleted "${value.lh_object_name}".`);
      await load();
    } catch (err: any) {
      setError(`Couldn't delete "${value.lh_object_name}": ${err.message}`);
    }
  };

  if (!aspect) return null;

  return (
    <>
      <Typography variant="subtitle1" sx={{ mt: 2 }}>
        Values of {aspectName}
      </Typography>
      {loading ? (
        <Box sx={{ display: "flex", justifyContent: "center", p: 2 }}>
          <CircularProgress size={24} />
        </Box>
      ) : (
        <List dense>
          {rows.map((q) => (
            <ListItem key={q.fact_uid}>
              <ListItemText
                primary={q.lh_object_name}
                secondary={`UID ${q.lh_object_uid} · fact ${q.fact_uid}`}
              />
              <ListItemSecondaryAction>
                <IconButton
                  edge="end"
                  aria-label={`Delete ${q.lh_object_name}`}
                  onClick={() => setToDelete(q)}
                  color="error"
                >
                  <DeleteIcon />
                </IconButton>
              </ListItemSecondaryAction>
            </ListItem>
          ))}
          {rows.length === 0 && (
            <ListItem>
              <ListItemText primary="No values yet" />
            </ListItem>
          )}
        </List>
      )}
      {error && <Alert severity="error">{error}</Alert>}
      {notice && <Alert severity="success">{notice}</Alert>}

      <Dialog open={toDelete !== null} onClose={() => setToDelete(null)}>
        <DialogTitle>Delete a value</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Delete “{toDelete?.lh_object_name}” as a value of {aspectName}? It’s
            refused while another fact still uses it.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setToDelete(null)}>Cancel</Button>
          <Button onClick={confirmDelete} color="error" autoFocus>
            Delete
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
};

const QualifyAspect: React.FC<QualifyAspectProps> = ({
  handleOpen,
  collection,
}) => {
  const {
    previewFacts,
    canSubmit,
    rejections,
    factCheck,
    validation,
    generatePreview,
    submitModel,
    isPreviewLoading,
    isSubmitting,
    previewError,
    submitError,
    clearErrors,
  } = useClarity2Modelling("qualify-aspect");

  const [version, setVersion] = React.useState(0);
  const [added, setAdded] = React.useState<string | null>(null);

  const handleSubmit = async (
    values: Values,
    { setFieldValue }: FormikHelpers<Values>
  ) => {
    try {
      clearErrors();
      setAdded(null);
      await submitModel(values);
      const names = values.values.map((v) => v.name.trim()).filter(Boolean);
      setAdded(`Added ${names.join(", ")}.`);
      setFieldValue("values", [{ name: "", definition: "" }]);
      setVersion((v) => v + 1);
    } catch (error) {
      console.error("Submission failed:", error);
    }
  };

  return (
    <Box sx={{ maxWidth: "1600px", mx: "auto" }}>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          Qualify Aspect
        </Typography>
        <Typography variant="body2" color="text.secondary">
          The values a kind of aspect can take, e.g. “blue” for colour
        </Typography>
      </Box>

      <Formik<Values>
        initialValues={qualifyAspectInitialValues(collection)}
        onSubmit={handleSubmit}
      >
        {({ values, setFieldValue }) => (
          <Form>
            <AutoPreview generatePreview={generatePreview} />
            <Grid container spacing={3}>
              {/* Left column: the aspect, its values, new values */}
              <Grid item xs={12} lg={6}>
                <Stack spacing={2}>
                  <Paper sx={{ p: 2 }}>
                    <Typography variant="h6" gutterBottom>
                      Aspect
                    </Typography>
                    <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
                      <TextField
                        size="small"
                        placeholder="UID"
                        value={values.aspect || ""}
                        sx={{ width: "120px" }}
                        disabled
                      />
                      <TextField
                        size="small"
                        placeholder="Pick a kind of aspect, e.g. colour"
                        value={values.aspectName}
                        sx={{ flexGrow: 1 }}
                        disabled
                      />
                      <IconButton
                        aria-label="Pick the aspect"
                        size="small"
                        onClick={() =>
                          handleOpen(
                            "aspect",
                            (_key: string, res: any) => {
                              if (!res?.lh_object_uid) return;
                              setAdded(null);
                              setFieldValue("aspect", res.lh_object_uid);
                              setFieldValue("aspectName", res.lh_object_name);
                            },
                            ASPECT,
                            "",
                            { exclude: INFORMATION_AND_ROLES }
                          )
                        }
                        sx={{
                          border: 1,
                          borderColor: "divider",
                          "&:hover": { borderColor: "primary.main" },
                        }}
                      >
                        <SearchIcon fontSize="inherit" />
                      </IconButton>
                    </Box>
                    <AspectValueList
                      aspect={values.aspect}
                      aspectName={values.aspectName}
                      version={version}
                    />
                  </Paper>

                  {values.aspect > 0 && (
                    <Paper sx={{ p: 2 }}>
                      <Typography variant="h6" gutterBottom>
                        Add values
                      </Typography>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        sx={{ mb: 1.5 }}
                      >
                        Each becomes a value of {values.aspectName}, defined the
                        library’s way.
                      </Typography>
                      <NewValues
                        rows={values.values}
                        kindName={values.aspectName}
                        setFieldValue={setFieldValue}
                        supertypeUid={values.aspect}
                        example="teal"
                        exampleDefinition="between green and blue"
                      />
                    </Paper>
                  )}
                </Stack>
              </Grid>

              {/* Right column: preview and submit */}
              <Grid item xs={12} lg={6}>
                <Stack spacing={2} sx={{ position: "sticky", top: 20 }}>
                  <Paper sx={{ p: 2 }}>
                    <Typography variant="subtitle2" gutterBottom>
                      Fact Preview
                    </Typography>
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      display="block"
                      sx={{ mb: 1 }}
                    >
                      {isPreviewLoading
                        ? "Generating preview..."
                        : `${previewFacts.length} facts will be generated`}
                    </Typography>
                    {isPreviewLoading ? (
                      <Box
                        sx={{ display: "flex", justifyContent: "center", p: 2 }}
                      >
                        <CircularProgress size={24} />
                      </Box>
                    ) : (
                      <Box sx={{ maxHeight: "300px", overflow: "auto" }}>
                        <Table
                          rows={previewFacts}
                          height={280}
                          rejections={rejections}
                        />
                      </Box>
                    )}
                  </Paper>

                  <Button
                    type="submit"
                    variant="contained"
                    size="large"
                    fullWidth
                    disabled={!canSubmit(values).ok}
                    startIcon={
                      isSubmitting ? (
                        <CircularProgress size={20} color="inherit" />
                      ) : (
                        <AutoAwesomeIcon />
                      )
                    }
                  >
                    {isSubmitting ? "Adding..." : "Add values"}
                  </Button>

                  {added && <Alert severity="success">{added}</Alert>}
                  {submitError && <Alert severity="error">{submitError}</Alert>}
                  <PreviewCheckNote
                    factCheck={factCheck}
                    validation={validation}
                  />
                  {previewError && (
                    <Alert severity="warning">
                      Preview failed: {previewError}
                    </Alert>
                  )}
                </Stack>
              </Grid>
            </Grid>
          </Form>
        )}
      </Formik>
    </Box>
  );
};

export default QualifyAspect;
