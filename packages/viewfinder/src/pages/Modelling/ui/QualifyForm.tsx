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
import Table from "./Table";
import PreviewCheckNote from "./PreviewCheckNote";
import AutoPreview from "./AutoPreview";
import NewValues from "./NewValues";
import type { PickerOptions } from "../pickerSettings";
import type { QualifyFormValues } from "../payloads/qualify";
import { qualifyInitialValues, valueDefinition } from "../payloads/qualify";
import type { Uid } from "@relica/types";

/**
 * The Qualify forms (#1122, #1123): the values a kind can take, e.g. black,
 * blue … for colour, or API 5CT, API 610 … for API standard. Pick a kind,
 * see its values, add new ones and delete one added by mistake. Qualify
 * Aspect and Qualify Information differ only in their settings.
 *
 * - The picker lists the settings' kind and its subtypes, minus any kinds
 *   that belong to other forms; Clarity2 refuses those as well.
 * - New values go through the preview and Clarity2's checks like the other
 *   forms: each becomes `value > 1726 > kind` with the library's definition
 *   split (docs/dev/modelling-expressions.md).
 * - Listing and deleting stay direct. Archivist refuses deleting a value
 *   that another fact still uses, and the form shows why.
 */

type Values = QualifyFormValues;

/** What tells one Qualify form from the other. */
export interface QualifySettings {
  modelType: "qualify-aspect" | "qualify-information";
  title: string;
  subtitle: string;
  /** The heading over the picked kind, e.g. "Aspect". */
  kindHeading: string;
  /** The picker button's label, e.g. "Pick the aspect". */
  pickLabel: string;
  placeholder: string;
  /** The picker lists this kind and its subtypes … */
  root: Uid;
  /** … minus these kinds and their subtypes. */
  exclude: Uid[];
  /** A sample new value, shown in the empty rows. */
  example: string;
  exampleDefinition: string;
}

interface Qualification {
  fact_uid: Uid;
  lh_object_uid: Uid;
  lh_object_name: string;
  rh_object_uid: Uid;
  partial_definition?: string | null;
  full_definition?: string | null;
}

interface QualifyFormProps {
  settings: QualifySettings;
  handleOpen: (
    key: string,
    setFieldValue: any,
    filter?: Uid | null,
    textFilter?: string,
    options?: PickerOptions,
  ) => void;
  collection: { uid: Uid; name: string };
}

/** The kind's values today, each deletable. */
const ValueList = ({
  kind,
  kindName,
  version,
}: {
  kind: Uid | null;
  kindName: string;
  /** Changes after a submit, to list the new values. */
  version: number;
}) => {
  const [rows, setRows] = React.useState<Qualification[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [toDelete, setToDelete] = React.useState<Qualification | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    if (!kind) {
      setRows([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await portalWs.sendRequest(
        FactActions.GET_QUALIFICATIONS,
        { uid: kind },
      );
      // Archivist answers the 1726 facts on either side; the kind's values
      // are the ones that qualify it.
      setRows(
        (Array.isArray(result) ? result : []).filter(
          (q: Qualification) => q.rh_object_uid === kind,
        ),
      );
    } catch (err) {
      console.error("Failed to fetch values:", err);
      setError("Couldn't load the values.");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [kind]);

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

  if (!kind) return null;

  return (
    <>
      <Typography variant="subtitle1" sx={{ mt: 2 }}>
        Values of {kindName}
      </Typography>
      {loading ? (
        <Box sx={{ display: "flex", justifyContent: "center", p: 2 }}>
          <CircularProgress size={24} />
        </Box>
      ) : (
        <List dense>
          {rows.map((q) => {
            const definition = valueDefinition(q, kindName);
            return (
              <ListItem key={q.fact_uid}>
                <ListItemText
                  primary={q.lh_object_name}
                  secondary={
                    <>
                      {definition && (
                        <Box component="span" sx={{ display: "block" }}>
                          {definition}
                        </Box>
                      )}
                      {`UID ${q.lh_object_uid} · fact ${q.fact_uid}`}
                    </>
                  }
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
            );
          })}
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
            Delete “{toDelete?.lh_object_name}” as a value of {kindName}? It’s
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

const QualifyForm: React.FC<QualifyFormProps> = ({
  settings,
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
  } = useClarity2Modelling(settings.modelType);

  const [version, setVersion] = React.useState(0);
  const [added, setAdded] = React.useState<string | null>(null);

  const handleSubmit = async (
    values: Values,
    { setFieldValue }: FormikHelpers<Values>,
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
          {settings.title}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {settings.subtitle}
        </Typography>
      </Box>

      <Formik<Values>
        initialValues={qualifyInitialValues(collection)}
        onSubmit={handleSubmit}
      >
        {({ values, setFieldValue }) => (
          <Form>
            <AutoPreview generatePreview={generatePreview} />
            <Grid container spacing={3}>
              {/* Left column: the kind, its values, new values */}
              <Grid item xs={12} lg={6}>
                <Stack spacing={2}>
                  <Paper sx={{ p: 2 }}>
                    <Typography variant="h6" gutterBottom>
                      {settings.kindHeading}
                    </Typography>
                    <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
                      <TextField
                        size="small"
                        placeholder="UID"
                        value={values.kind || ""}
                        sx={{ width: "120px" }}
                        disabled
                      />
                      <TextField
                        size="small"
                        placeholder={settings.placeholder}
                        value={values.kindName}
                        sx={{ flexGrow: 1 }}
                        disabled
                      />
                      <IconButton
                        aria-label={settings.pickLabel}
                        size="small"
                        onClick={() =>
                          handleOpen(
                            "kind",
                            (_key: string, res: any) => {
                              if (!res?.lh_object_uid) return;
                              setAdded(null);
                              setFieldValue("kind", res.lh_object_uid);
                              setFieldValue("kindName", res.lh_object_name);
                            },
                            settings.root,
                            "",
                            // A kind is picked, never a value (#1123).
                            { exclude: settings.exclude, withoutValues: true },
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
                    <ValueList
                      kind={values.kind}
                      kindName={values.kindName}
                      version={version}
                    />
                  </Paper>

                  {values.kind !== null && (
                    <Paper sx={{ p: 2 }}>
                      <Typography variant="h6" gutterBottom>
                        Add values
                      </Typography>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        sx={{ mb: 1.5 }}
                      >
                        Each becomes a value of {values.kindName}, defined the
                        library’s way.
                      </Typography>
                      <NewValues
                        rows={values.values}
                        kindName={values.kindName}
                        setFieldValue={setFieldValue}
                        supertypeUid={values.kind}
                        example={settings.example}
                        exampleDefinition={settings.exampleDefinition}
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

export default QualifyForm;
