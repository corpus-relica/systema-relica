import * as React from "react";
import Grid from "@mui/material/Grid";
import {
  Button,
  Alert,
  CircularProgress,
  Box,
  Typography,
  Paper,
  TextField,
  IconButton,
} from "@mui/material";
import {
  Add as AddIcon,
  Remove as RemoveIcon,
  Search as SearchIcon,
} from "@mui/icons-material";
import Table from "../ui/Table";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import KGEntityField from "../ui/KGEntityField";
import DefinitionField from "../ui/DefinitionField";
import { Formik, Field, Form, FieldArray } from "formik";
import { z } from "zod";
import { KindOfAspect, KindOfAspectSchema } from "@relica/types";
import { useZodValidation } from "../../../hooks/useZodValidation";

interface CreateAspectProps {
  handleOpen: (key: string, setFieldValue: any, filter?: number) => void;
  handleClose: (res: any) => void;
  collection: { uid: number; name: string };
}

const CreateAspect: React.FC<CreateAspectProps> = (props) => {
  const { handleOpen, handleClose, collection } = props;

  // Validation schema for aspects using imported schema
  const aspectValidationSchema =
    // KindOfAspectSchema ?
    KindOfAspectSchema.pick({
      name: true,
    }).extend({
      name: z.string().min(1, "Aspect name is required"),
      definitions: z.array(z.string()),
    });
  // :
  //   z.object({
  //     name: z.string().min(1, "Aspect name is required"),
  //     definitions: z.array(z.string()).optional(),
  //   });

  const { validate: validateForm, getFormikErrors } = useZodValidation({
    schema: aspectValidationSchema,
    mode: "onChange",
    debounceMs: 300,
  });

  // Single hook instance manages all state
  const {
    previewFacts,
    isSubmitting,
    submitError,
    generatePreview,
    submitModel,
    clearErrors,
  } = useClarity2Modelling("aspect");

  const initialValues = {
    name: "",
    definitions: [], // Changed to array to match schema
    supertype: {
      lh_object_uid: null,
      lh_object_name: "",
      rh_object_uid: 790229,
      rh_object_name: "aspect",
    },
    qualifications: [],
    possessors: [],
    collection: collection,
  };

  const [submissionStatus, setSubmissionStatus] = React.useState<
    "none" | "success" | "error"
  >("none");

  const handleSubmit = async (values: any, { resetForm }: any) => {
    try {
      clearErrors();
      setSubmissionStatus("none");

      await submitModel(values);

      setSubmissionStatus("success");
      resetForm();

      // Clear success message after 3 seconds
      setTimeout(() => setSubmissionStatus("none"), 3000);
    } catch (error) {
      setSubmissionStatus("error");
      console.error("Submission failed:", error);
    }
  };

  return (
    <Box>
      <Typography variant="h5" component="h2" gutterBottom>
        Create Aspect
      </Typography>
      <Typography variant="body2" color="text.secondary" paragraph>
        Define aspect entities with their specialization relationships,
        possessor types, and qualifications.
      </Typography>
      <Typography
        variant="caption"
        display="block"
        sx={{ mb: 2, fontStyle: "italic" }}
      >
        Instructions: Specify the aspect's supertype, entities that can possess
        this aspect, and any measurable qualifications.
      </Typography>

      <Formik
        initialValues={initialValues}
        onSubmit={handleSubmit}
        validate={async (values) => {
          await validateForm(values);
          return getFormikErrors();
        }}
      >
        {({ setFieldValue, values }) => {
          // Generate preview when form values change
          React.useEffect(() => {
            const updatePreview = async () => {
              const { name, definition, supertype } = values;

              // Only generate preview if core fields are present
              if (
                name &&
                name.trim().length > 0 &&
                supertype &&
                supertype.lh_object_uid
              ) {
                await generatePreview(values);
              }
            };

            updatePreview();
          }, [values]);

          return (
            <Form>
              <Grid container spacing={3} sx={{ mb: 3 }}>
                <Grid item xs={12} md={6}>
                  <Paper sx={{ p: 3 }}>
                    <Typography variant="h6" gutterBottom>
                      Basic Definition
                    </Typography>

                    {/* Aspect Supertype */}
                    <Box sx={{ mb: 3 }}>
                      <KGEntityField
                        name="supertype"
                        label="Aspect Supertype"
                        handleOpen={handleOpen}
                        searchConeUID={790229} // Aspect category UID
                      />
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        display="block"
                        sx={{ mt: 1 }}
                      >
                        The parent aspect category this new aspect specializes
                        from (searched within UID: 790229).
                      </Typography>
                    </Box>

                    {/* Aspect Name */}
                    <Box sx={{ mb: 3 }}>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        gutterBottom
                      >
                        Aspect Name
                      </Typography>
                      <Field name="name">
                        {({ field, meta }: any) => (
                          <TextField
                            {...field}
                            fullWidth
                            size="small"
                            placeholder="Enter the name for the new aspect"
                            error={meta.touched && !!meta.error}
                            helperText={meta.touched && meta.error}
                          />
                        )}
                      </Field>
                    </Box>

                    {/* Aspect Definition */}
                    <Box sx={{ mb: 2 }}>
                      <DefinitionField
                        name="definition"
                        fieldName="definition"
                        setFieldValue={setFieldValue}
                        small={true}
                      />
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        display="block"
                        sx={{ mt: 1 }}
                      >
                        Detailed definition of what this aspect represents.
                      </Typography>
                    </Box>
                  </Paper>
                </Grid>

                <Grid item xs={12} md={6}>
                  <Paper sx={{ p: 3 }}>
                    <FieldArray name="possessors">
                      {({ push, remove }) => (
                        <Box>
                          <Typography variant="h6" gutterBottom>
                            Possessors
                          </Typography>
                          <Typography
                            variant="body2"
                            color="text.secondary"
                            sx={{ mb: 2 }}
                          >
                            Entities that can possess this aspect (creates "can
                            have as aspect a" facts)
                          </Typography>

                          {values.possessors.map((_: any, index: number) => (
                            <Box
                              key={index}
                              sx={{
                                mb: 2,
                                p: 2,
                                border: 1,
                                borderColor: "divider",
                                borderRadius: 1,
                              }}
                            >
                              <Box
                                sx={{
                                  display: "flex",
                                  gap: 1,
                                  alignItems: "center",
                                  mb: 1,
                                }}
                              >
                                <Field
                                  name={`possessors.${index}.lh_object_uid`}
                                >
                                  {({ field }: any) => (
                                    <TextField
                                      {...field}
                                      size="small"
                                      placeholder="UID"
                                      sx={{ width: "100px" }}
                                    />
                                  )}
                                </Field>
                                <Field
                                  name={`possessors.${index}.lh_object_name`}
                                >
                                  {({ field }: any) => (
                                    <TextField
                                      {...field}
                                      size="small"
                                      placeholder="Possessor name"
                                      sx={{ flexGrow: 1 }}
                                    />
                                  )}
                                </Field>
                                <IconButton
                                  size="small"
                                  onClick={() => {
                                    handleOpen(
                                      `possessors.${index}`,
                                      setFieldValue,
                                      740000
                                    );
                                  }}
                                  sx={{
                                    border: 1,
                                    borderColor: "divider",
                                    "&:hover": { borderColor: "primary.main" },
                                  }}
                                >
                                  <SearchIcon fontSize="inherit" />
                                </IconButton>
                                <IconButton
                                  size="small"
                                  onClick={() => remove(index)}
                                  color="error"
                                >
                                  <RemoveIcon fontSize="inherit" />
                                </IconButton>
                              </Box>
                            </Box>
                          ))}

                          <Button
                            type="button"
                            variant="outlined"
                            size="small"
                            startIcon={<AddIcon />}
                            onClick={() =>
                              push({ lh_object_uid: "", lh_object_name: "" })
                            }
                            sx={{ mt: 1 }}
                          >
                            Add Possessor
                          </Button>
                        </Box>
                      )}
                    </FieldArray>
                  </Paper>
                </Grid>
              </Grid>

              <Grid container spacing={3}>
                <Grid item xs={12}>
                  <Paper sx={{ p: 3, mb: 2 }}>
                    <FieldArray name="qualifications">
                      {({ push, remove }) => (
                        <Box>
                          <Typography variant="h6" gutterBottom>
                            Qualifications
                          </Typography>
                          <Typography
                            variant="body2"
                            color="text.secondary"
                            sx={{ mb: 2 }}
                          >
                            Specific qualities or measures that qualify this
                            aspect
                          </Typography>

                          {values.qualifications.map(
                            (_: any, index: number) => (
                              <Box
                                key={index}
                                sx={{
                                  mb: 3,
                                  p: 2,
                                  border: 1,
                                  borderColor: "divider",
                                  borderRadius: 1,
                                }}
                              >
                                <Grid container spacing={2}>
                                  <Grid item xs={12} md={4}>
                                    <Typography
                                      variant="body2"
                                      color="text.secondary"
                                      gutterBottom
                                    >
                                      Qualification Name
                                    </Typography>
                                    <Field
                                      name={`qualifications.${index}.name`}
                                    >
                                      {({ field }: any) => (
                                        <TextField
                                          {...field}
                                          fullWidth
                                          size="small"
                                          placeholder="Enter qualification name"
                                        />
                                      )}
                                    </Field>
                                  </Grid>

                                  <Grid item xs={12} md={3}>
                                    <Typography
                                      variant="body2"
                                      color="text.secondary"
                                      gutterBottom
                                    >
                                      Value (Optional)
                                    </Typography>
                                    <Field
                                      name={`qualifications.${index}.value`}
                                    >
                                      {({ field }: any) => (
                                        <TextField
                                          {...field}
                                          fullWidth
                                          size="small"
                                          placeholder="Value"
                                        />
                                      )}
                                    </Field>
                                  </Grid>

                                  <Grid item xs={12} md={4}>
                                    <Typography
                                      variant="body2"
                                      color="text.secondary"
                                      gutterBottom
                                    >
                                      Unit of Measure (Optional)
                                    </Typography>
                                    <Box
                                      sx={{
                                        display: "flex",
                                        gap: 1,
                                        alignItems: "center",
                                      }}
                                    >
                                      <Field
                                        name={`qualifications.${index}.uom.lh_object_uid`}
                                      >
                                        {({ field }: any) => (
                                          <TextField
                                            {...field}
                                            size="small"
                                            placeholder="UID"
                                            sx={{ width: "80px" }}
                                          />
                                        )}
                                      </Field>
                                      <Field
                                        name={`qualifications.${index}.uom.lh_object_name`}
                                      >
                                        {({ field }: any) => (
                                          <TextField
                                            {...field}
                                            size="small"
                                            placeholder="Unit name"
                                            sx={{ flexGrow: 1 }}
                                          />
                                        )}
                                      </Field>
                                      <IconButton
                                        size="small"
                                        onClick={() => {
                                          handleOpen(
                                            `qualifications.${index}.uom`,
                                            setFieldValue,
                                            740000
                                          );
                                        }}
                                        sx={{
                                          border: 1,
                                          borderColor: "divider",
                                          "&:hover": {
                                            borderColor: "primary.main",
                                          },
                                        }}
                                      >
                                        <SearchIcon fontSize="inherit" />
                                      </IconButton>
                                    </Box>
                                  </Grid>

                                  <Grid item xs={12} md={1}>
                                    <Box
                                      sx={{
                                        display: "flex",
                                        alignItems: "end",
                                        height: "100%",
                                        pb: 1,
                                      }}
                                    >
                                      <IconButton
                                        size="small"
                                        onClick={() => remove(index)}
                                        color="error"
                                      >
                                        <RemoveIcon />
                                      </IconButton>
                                    </Box>
                                  </Grid>
                                </Grid>
                              </Box>
                            )
                          )}

                          <Button
                            type="button"
                            variant="outlined"
                            size="small"
                            startIcon={<AddIcon />}
                            onClick={() =>
                              push({
                                name: "",
                                value: "",
                                uom: { lh_object_uid: "", lh_object_name: "" },
                              })
                            }
                            sx={{ mt: 1 }}
                          >
                            Add Qualification
                          </Button>
                        </Box>
                      )}
                    </FieldArray>
                  </Paper>
                </Grid>

                <Grid item xs={12}>
                  <Paper sx={{ p: 2, mb: 2 }}>
                    <Typography variant="h6" gutterBottom>
                      Generated Facts Preview
                    </Typography>
                    <Table rows={previewFacts} height={300} />
                  </Paper>
                </Grid>
              </Grid>

              <Box sx={{ mt: 2, mb: 2 }}>
                <Button
                  type="submit"
                  variant="contained"
                  disabled={isSubmitting || previewFacts.length === 0}
                  startIcon={
                    isSubmitting ? <CircularProgress size={20} /> : undefined
                  }
                >
                  {isSubmitting ? "Submitting..." : "Submit Aspect"}
                </Button>
              </Box>

              {submissionStatus === "success" && (
                <Alert severity="success" sx={{ mb: 2 }}>
                  Aspect created successfully!
                </Alert>
              )}

              {(submissionStatus === "error" || submitError) && (
                <Alert severity="error" sx={{ mb: 2 }}>
                  {submitError || "Failed to create aspect. Please try again."}
                </Alert>
              )}
            </Form>
          );
        }}
      </Formik>
    </Box>
  );
};

export default CreateAspect;
