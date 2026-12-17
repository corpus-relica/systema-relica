import * as React from "react";
import {
  Button,
  Alert,
  CircularProgress,
  Box,
  Typography,
  Paper,
  TextField,
  Grid,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Formik, Form } from "formik";
import { portalWs } from "../../socket";
import { EntityActions } from "@relica/websocket-contracts";
import type { Uid } from "@relica/types";

interface CreateCollectionProps {
  handleOpen?: (key: string, setFieldValue: any, filter?: number) => void;
  handleClose?: (res: any) => void;
  collection?: { uid: Uid; name: string };
  onSuccess?: () => void; // New prop for standalone usage
}

const CreateCollection: React.FC<CreateCollectionProps> = (props) => {
  const queryClient = useQueryClient();
  const { handleOpen, handleClose, collection, onSuccess } = props;

  const initialValues = {
    name: "",
    description: "",
  };

  const [submissionStatus, setSubmissionStatus] = React.useState("none");
  const [errorMessage, setErrorMessage] = React.useState("");

  const mutation = useMutation({
    mutationFn: async (values: { name: string; description: string }) => {
      try {
        const result = await portalWs.sendRequest(
          EntityActions.COLLECTION_CREATE,
          {
            name: values.name,
            description: values.description || undefined,
          },
        );
        return result;
      } catch (error) {
        throw new Error(
          error instanceof Error
            ? error.message
            : "Failed to create collection",
        );
      }
    },
    onMutate: () => {
      setSubmissionStatus("pending");
      setErrorMessage("");
    },
    onSuccess: (data) => {
      setSubmissionStatus("success");
      setErrorMessage("");

      // Invalidate collections query to refresh the dropdown
      queryClient.invalidateQueries({ queryKey: ["collections"] });

      // Call onSuccess callback if provided (for standalone usage)
      if (onSuccess) {
        setTimeout(() => {
          onSuccess();
        }, 1500);
      } else {
        // Clear success message after 3 seconds (for Modelling usage)
        setTimeout(() => setSubmissionStatus("none"), 3000);
      }
    },
    onError: (error: Error) => {
      setSubmissionStatus("error");
      setErrorMessage(
        error.message || "Failed to create collection. Please try again.",
      );
    },
  });

  const validateForm = (values: { name: string; description: string }) => {
    const errors: { name?: string } = {};

    if (!values.name || values.name.trim().length === 0) {
      errors.name = "Collection name is required";
    }

    return errors;
  };

  return (
    <Box>
      <Typography variant="h5" component="h2" gutterBottom>
        Create Collection
      </Typography>
      <Typography variant="body2" color="text.secondary" paragraph>
        Create a new collection to organize your knowledge modeling work.
        Collections help group related facts and concepts together.
      </Typography>
      <Typography
        variant="caption"
        display="block"
        sx={{ mb: 2, fontStyle: "italic" }}
      >
        Instructions: Enter a descriptive name for your collection and
        optionally add a description to explain its purpose.
      </Typography>

      <Grid container spacing={3}>
        <Grid item xs={12} md={8}>
          <Paper sx={{ p: 3 }}>
            <Formik
              initialValues={initialValues}
              validate={validateForm}
              onSubmit={(values, { resetForm }) => {
                mutation.mutate(values, {
                  onSuccess: () => {
                    resetForm();
                  },
                });
              }}
            >
              {({
                values,
                errors,
                touched,
                handleChange,
                handleBlur,
                isValid,
                dirty,
              }) => (
                <Form>
                  <Box sx={{ mb: 3 }}>
                    <TextField
                      fullWidth
                      name="name"
                      label="Collection Name"
                      value={values.name}
                      onChange={handleChange}
                      onBlur={handleBlur}
                      error={!!(errors.name && touched.name)}
                      helperText={touched.name && errors.name}
                      required
                      placeholder="Enter a name for your collection..."
                      sx={{ mb: 2 }}
                    />

                    <TextField
                      fullWidth
                      name="description"
                      label="Description (Optional)"
                      value={values.description}
                      onChange={handleChange}
                      onBlur={handleBlur}
                      multiline
                      rows={3}
                      placeholder="Describe the purpose of this collection..."
                    />
                  </Box>

                  <Box sx={{ mt: 3, mb: 2 }}>
                    <Button
                      type="submit"
                      variant="contained"
                      disabled={
                        submissionStatus === "pending" || !isValid || !dirty
                      }
                      startIcon={
                        submissionStatus === "pending" ? (
                          <CircularProgress size={20} />
                        ) : undefined
                      }
                    >
                      {submissionStatus === "pending"
                        ? "Creating..."
                        : "Create Collection"}
                    </Button>
                  </Box>

                  {submissionStatus === "success" && (
                    <Alert severity="success" sx={{ mb: 2 }}>
                      Collection created successfully!{" "}
                      {onSuccess
                        ? "Returning to collections list..."
                        : "You can now use it to organize your facts."}
                    </Alert>
                  )}

                  {submissionStatus === "error" && (
                    <Alert severity="error" sx={{ mb: 2 }}>
                      {errorMessage}
                    </Alert>
                  )}
                </Form>
              )}
            </Formik>
          </Paper>
        </Grid>
        <Grid item xs={12} md={4}>
          <Paper sx={{ p: 2 }}>
            <Typography variant="h6" gutterBottom>
              Collection Guidelines
            </Typography>
            <Typography variant="body2" color="text.secondary" paragraph>
              • Choose descriptive names that clearly indicate the collection's
              purpose
            </Typography>
            <Typography variant="body2" color="text.secondary" paragraph>
              • Collections help organize facts by topic, project, or domain
            </Typography>
            <Typography variant="body2" color="text.secondary" paragraph>
              • Once created, collections will appear in the dropdown for fact
              assignment
            </Typography>
            <Typography variant="body2" color="text.secondary">
              • You can use collections to filter and browse your knowledge base
            </Typography>
          </Paper>
        </Grid>
      </Grid>
    </Box>
  );
};

export default CreateCollection;
