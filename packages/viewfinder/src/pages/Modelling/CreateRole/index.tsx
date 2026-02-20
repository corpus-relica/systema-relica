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
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Divider,
} from "@mui/material";
import {
  Add as AddIcon,
  Remove as RemoveIcon,
  Search as SearchIcon,
} from "@mui/icons-material";
import { SelectChangeEvent } from "@mui/material/Select";
import Table from "../ui/Table";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import KGEntityField from "../ui/KGEntityField";
import DefinitionField from "../ui/DefinitionField";

import { Formik, Field, Form, FieldArray } from "formik";
import { z } from "zod";
import { KindOfRole, KindOfRoleSchema } from "@relica/types";
import { useZodValidation } from "../../../hooks/useZodValidation";

/**
 * CreateRoleV2 - Migrated to use Clarity2 pipeline
 * Part of Phase 3 simple model migrations
 * Creates roles with specialization, role players, and requiring relations via Clarity2
 */

interface CreateRoleV2Props {
  handleOpen: (key: string, setFieldValue: any, filter?: number) => void;
  handleClose: (res: any) => void;
  collection: { uid: number; name: string };
}

const ROLE_UID = 160170;
const PHYSICAL_OBJECT_UID = 730044;
const RELATION_UID = 2850;


const CreateRoleV2: React.FC<CreateRoleV2Props> = (props) => {
  const { handleOpen, handleClose, collection } = props;
  
  // Validation schema for roles using imported schema
  const roleValidationSchema = KindOfRoleSchema ? 
    KindOfRoleSchema.pick({
      name: true,
    }).extend({
      name: z.string().min(1, "Role name is required"),
      definition: z.string().optional(),
    }) : 
    z.object({
      name: z.string().min(1, "Role name is required"),
      definition: z.string().optional(),
    });

  const {
    validate: validateForm,
    getFormikErrors,
  } = useZodValidation({
    schema: roleValidationSchema,
    mode: 'onChange',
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
  } = useClarity2Modelling("role");

  const initialValues = {
    name: "",
    definition: "",
    supertype: {
      lh_object_uid: null,
      lh_object_name: "",
    },
    definitiveRolePlayers: [],
    possibleRolePlayers: [],
    requiringRelations: [],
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
        Create Role
      </Typography>
      <Typography variant="body2" color="text.secondary" paragraph>
        Define a role that entities can play within relationships in your domain
        model.
      </Typography>
      <Typography
        variant="caption"
        display="block"
        sx={{ mb: 2, fontStyle: "italic" }}
      >
        Instructions: Specify the role definition, who can play this role, and
        which relationships require it.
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
            <Grid container spacing={3}>
              <Grid item xs={12} md={8}>
                <Paper sx={{ p: 3, mb: 3 }}>
                  <Typography variant="h6" gutterBottom>
                    Basic Definition
                  </Typography>

                  {/* Role Supertype */}
                  <Box sx={{ mb: 3 }}>
                    <KGEntityField
                      name="supertype"
                      label="Role Supertype"
                      handleOpen={handleOpen}
                      searchConeUID={ROLE_UID} // Role category UID
                    />
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      display="block"
                      sx={{ mt: 1 }}
                    >
                      The parent role category this new role specializes from
                      (searched within UID: {ROLE_UID}).
                    </Typography>
                  </Box>

                  {/* Role Name */}
                  <Box sx={{ mb: 3 }}>
                    <Typography
                      variant="body2"
                      color="text.secondary"
                      gutterBottom
                    >
                      Role Name
                    </Typography>
                    <Field name="name">
                      {({ field, meta }: any) => (
                        <TextField
                          {...field}
                          fullWidth
                          size="small"
                          placeholder="Enter the name for the new role"
                          error={meta.touched && !!meta.error}
                          helperText={meta.touched && meta.error}
                        />
                      )}
                    </Field>
                  </Box>

                  {/* Role Definition */}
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
                      Detailed definition of what this role represents in the
                      context of relationships.
                    </Typography>
                  </Box>
                </Paper>

                {/* Role Players Section */}
                <Paper sx={{ p: 3, mb: 3 }}>
                  <Typography variant="h6" gutterBottom>
                    Role Players
                  </Typography>
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ mb: 3 }}
                  >
                    Define which entities can play this role in relationships.
                  </Typography>

                  <Grid container spacing={3}>
                    {/* Definitive Role Players */}
                    <Grid item xs={12} md={6}>
                      <Box
                        sx={{
                          p: 2,
                          border: 1,
                          borderColor: "divider",
                          borderRadius: 1,
                          height: "fit-content",
                        }}
                      >
                        <Typography
                          variant="subtitle2"
                          color="text.secondary"
                          gutterBottom
                          sx={{ fontWeight: "medium" }}
                        >
                          Role Players By Definition (UID: 5343)
                        </Typography>
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          display="block"
                          sx={{ mb: 2 }}
                        >
                          Entities that definitively play this role by their
                          nature.
                        </Typography>

                        <FieldArray name="definitiveRolePlayers">
                          {({ push, remove }) => (
                            <Box>
                              {values.definitiveRolePlayers.length === 0 && (
                                <Typography
                                  variant="body2"
                                  color="text.secondary"
                                  sx={{ mb: 2, fontStyle: "italic" }}
                                >
                                  No definitive role players specified.
                                </Typography>
                              )}

                              {values.definitiveRolePlayers.map(
                                (_: any, index: number) => (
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
                                        justifyContent: "space-between",
                                        alignItems: "center",
                                        mb: 1,
                                      }}
                                    >
                                      <Typography
                                        variant="body2"
                                        color="text.secondary"
                                      >
                                        Player #{index + 1}
                                      </Typography>
                                      <IconButton
                                        size="small"
                                        color="error"
                                        onClick={() => remove(index)}
                                        sx={{
                                          opacity: 0.7,
                                          "&:hover": { opacity: 1 },
                                        }}
                                      >
                                        <RemoveIcon fontSize="small" />
                                      </IconButton>
                                    </Box>

                                    <Box
                                      sx={{
                                        display: "flex",
                                        gap: 1,
                                        alignItems: "center",
                                      }}
                                    >
                                      <Field
                                        name={`definitiveRolePlayers.${index}.lh_object_uid`}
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
                                        name={`definitiveRolePlayers.${index}.lh_object_name`}
                                      >
                                        {({ field }: any) => (
                                          <TextField
                                            {...field}
                                            size="small"
                                            placeholder="Entity name"
                                            sx={{ flexGrow: 1 }}
                                          />
                                        )}
                                      </Field>
                                      <IconButton
                                        aria-label="search"
                                        size="small"
                                        onClick={() => {
                                          handleOpen(
                                            `definitiveRolePlayers.${index}`,
                                            setFieldValue,
                                            PHYSICAL_OBJECT_UID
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
                                    lh_object_uid: "",
                                    lh_object_name: "",
                                  })
                                }
                                sx={{ mt: 1 }}
                              >
                                Add Definitive Player
                              </Button>
                            </Box>
                          )}
                        </FieldArray>
                      </Box>
                    </Grid>

                    {/* Possible Role Players */}
                    <Grid item xs={12} md={6}>
                      <Box
                        sx={{
                          p: 2,
                          border: 1,
                          borderColor: "divider",
                          borderRadius: 1,
                          height: "fit-content",
                        }}
                      >
                        <Typography
                          variant="subtitle2"
                          color="text.secondary"
                          gutterBottom
                          sx={{ fontWeight: "medium" }}
                        >
                          Possible Role Players (UID: 4714)
                        </Typography>
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          display="block"
                          sx={{ mb: 2 }}
                        >
                          Entities that can potentially play this role under
                          certain conditions.
                        </Typography>

                        <FieldArray name="possibleRolePlayers">
                          {({ push, remove }) => (
                            <Box>
                              {values.possibleRolePlayers.length === 0 && (
                                <Typography
                                  variant="body2"
                                  color="text.secondary"
                                  sx={{ mb: 2, fontStyle: "italic" }}
                                >
                                  No possible role players specified.
                                </Typography>
                              )}

                              {values.possibleRolePlayers.map(
                                (_: any, index: number) => (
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
                                        justifyContent: "space-between",
                                        alignItems: "center",
                                        mb: 1,
                                      }}
                                    >
                                      <Typography
                                        variant="body2"
                                        color="text.secondary"
                                      >
                                        Player #{index + 1}
                                      </Typography>
                                      <IconButton
                                        size="small"
                                        color="error"
                                        onClick={() => remove(index)}
                                        sx={{
                                          opacity: 0.7,
                                          "&:hover": { opacity: 1 },
                                        }}
                                      >
                                        <RemoveIcon fontSize="small" />
                                      </IconButton>
                                    </Box>

                                    <Box
                                      sx={{
                                        display: "flex",
                                        gap: 1,
                                        alignItems: "center",
                                      }}
                                    >
                                      <Field
                                        name={`possibleRolePlayers.${index}.lh_object_uid`}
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
                                        name={`possibleRolePlayers.${index}.lh_object_name`}
                                      >
                                        {({ field }: any) => (
                                          <TextField
                                            {...field}
                                            size="small"
                                            placeholder="Entity name"
                                            sx={{ flexGrow: 1 }}
                                          />
                                        )}
                                      </Field>
                                      <IconButton
                                        aria-label="search"
                                        size="small"
                                        onClick={() => {
                                          handleOpen(
                                            `possibleRolePlayers.${index}`,
                                            setFieldValue,
                                            PHYSICAL_OBJECT_UID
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
                                    lh_object_uid: "",
                                    lh_object_name: "",
                                  })
                                }
                                sx={{ mt: 1 }}
                              >
                                Add Possible Player
                              </Button>
                            </Box>
                          )}
                        </FieldArray>
                      </Box>
                    </Grid>
                  </Grid>
                </Paper>

                {/* Requiring Relations Section */}
                <Paper sx={{ p: 3, mb: 3 }}>
                  <Typography variant="h6" gutterBottom>
                    Requiring Relations
                  </Typography>
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ mb: 3 }}
                  >
                    Specify which relationships must have this role as one of
                    their participants.
                  </Typography>

                  <FieldArray name="requiringRelations">
                    {({ push, remove }) => (
                      <Box>
                        {values.requiringRelations.length === 0 && (
                          <Typography
                            variant="body2"
                            color="text.secondary"
                            sx={{ mb: 2, fontStyle: "italic" }}
                          >
                            No requiring relations specified.
                          </Typography>
                        )}

                        {values.requiringRelations.map(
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
                              <Box
                                sx={{
                                  display: "flex",
                                  justifyContent: "space-between",
                                  alignItems: "center",
                                  mb: 2,
                                }}
                              >
                                <Typography
                                  variant="body2"
                                  color="text.secondary"
                                >
                                  Requiring Relation #{index + 1}
                                </Typography>
                                <IconButton
                                  size="small"
                                  color="error"
                                  onClick={() => remove(index)}
                                  sx={{
                                    opacity: 0.7,
                                    "&:hover": { opacity: 1 },
                                  }}
                                >
                                  <RemoveIcon fontSize="small" />
                                </IconButton>
                              </Box>

                              <Grid container spacing={2}>
                                <Grid item xs={12} md={4}>
                                  <Typography
                                    variant="body2"
                                    color="text.secondary"
                                    gutterBottom
                                  >
                                    Relation
                                  </Typography>
                                  <Box
                                    sx={{
                                      display: "flex",
                                      gap: 1,
                                      alignItems: "center",
                                      mb: 1,
                                    }}
                                  >
                                    <Field
                                      name={`requiringRelations.${index}.fact.lh_object_uid`}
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
                                      name={`requiringRelations.${index}.fact.lh_object_name`}
                                    >
                                      {({ field }: any) => (
                                        <TextField
                                          {...field}
                                          size="small"
                                          placeholder="Relation name"
                                          sx={{ flexGrow: 1 }}
                                        />
                                      )}
                                    </Field>
                                    <IconButton
                                      aria-label="search"
                                      size="small"
                                      onClick={() => {
                                        handleOpen(
                                          `requiringRelations.${index}.fact`,
                                          setFieldValue,
                                          RELATION_UID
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

                                <Grid item xs={12} md={4}>
                                  <Typography
                                    variant="body2"
                                    color="text.secondary"
                                    gutterBottom
                                  >
                                    Role Position (UID: 4731/4733)
                                  </Typography>
                                  <FormControl fullWidth size="small">
                                    <InputLabel
                                      id={`role-index-${index}-label`}
                                    >
                                      Role Index
                                    </InputLabel>
                                    <Select
                                      labelId={`role-index-${index}-label`}
                                      id={`role-index-${index}`}
                                      value={
                                        values.requiringRelations[index]
                                          ?.roleIndex || ""
                                      }
                                      label="Role Index"
                                      onChange={(event: SelectChangeEvent) => {
                                        setFieldValue(
                                          `requiringRelations.${index}.roleIndex`,
                                          Number(event.target.value)
                                        );
                                      }}
                                    >
                                      <MenuItem value="">
                                        <em>Select position...</em>
                                      </MenuItem>
                                      <MenuItem value={1}>
                                        Requires role-1 as a
                                      </MenuItem>
                                      <MenuItem value={2}>
                                        Requires role-2 as a
                                      </MenuItem>
                                    </Select>
                                  </FormControl>
                                </Grid>

                                <Grid item xs={12} md={4}>
                                  <Typography
                                    variant="body2"
                                    color="text.secondary"
                                    gutterBottom
                                  >
                                    Role Name
                                  </Typography>
                                  <Box
                                    sx={{
                                      p: 1,
                                      bgcolor: "primary.50",
                                      border: 1,
                                      borderColor: "primary.200",
                                      borderRadius: 1,
                                    }}
                                  >
                                    <Typography
                                      variant="body2"
                                      color="primary.main"
                                    >
                                      {values.name ||
                                        "[Role name will appear here]"}
                                    </Typography>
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
                              fact: { lh_object_uid: "", lh_object_name: "" },
                              roleIndex: null,
                            })
                          }
                          sx={{ mt: 1 }}
                        >
                          Add Requiring Relation
                        </Button>
                      </Box>
                    )}
                  </FieldArray>
                </Paper>

                <Box sx={{ mt: 2, mb: 2 }}>
                  <Button
                    type="submit"
                    variant="contained"
                    disabled={isSubmitting || previewFacts.length === 0}
                    startIcon={
                      isSubmitting ? <CircularProgress size={20} /> : undefined
                    }
                  >
                    {isSubmitting ? "Submitting..." : "Submit Role"}
                  </Button>
                </Box>

                {submissionStatus === "success" && (
                  <Alert severity="success" sx={{ mb: 2 }}>
                    Role created successfully!
                  </Alert>
                )}

                {(submissionStatus === "error" || submitError) && (
                  <Alert severity="error" sx={{ mb: 2 }}>
                    {submitError || "Failed to create role. Please try again."}
                  </Alert>
                )}
              </Grid>

              <Grid item xs={12} md={4}>
                <Paper sx={{ p: 2, position: "sticky", top: 20 }}>
                  <Typography variant="h6" gutterBottom>
                    Generated Facts Preview
                  </Typography>
                  <Table rows={previewFacts} height={600} />
                </Paper>
              </Grid>
            </Grid>

          </Form>
          );
        }}
      </Formik>
    </Box>
  );
};

export default CreateRoleV2;
