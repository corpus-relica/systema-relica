import React from "react";
import Box from "@mui/material/Box";
import Grid from "@mui/material/Grid";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

interface Fact {
  fact_uid?: number;
  lh_object_uid?: number;
  lh_object_name?: string;
  rel_type_uid?: number;
  rel_type_name?: string;
  rh_object_uid?: number;
  rh_object_name?: string;
}

const CellText: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Typography
    variant="caption"
    sx={{ fontFamily: "monospace", fontSize: "0.7rem", lineHeight: 1.4 }}
  >
    {children}
  </Typography>
);

const WorkflowFactsVisualizer = (props: {
  facts: (Fact | string)[];
  sparse: boolean;
}) => {
  const { facts, sparse } = props;

  if (!facts || facts.length === 0) return null;

  return (
    <Stack spacing={0.5}>
      <Box
        sx={{
          bgcolor: "background.paper",
          borderRadius: 1,
          overflow: "hidden",
          border: 1,
          borderColor: "divider",
        }}
      >
        {facts.map((item: any, index: number) => (
          <Grid
            key={index}
            container
            sx={{
              bgcolor: index % 2 === 0 ? "action.hover" : "transparent",
              px: 0.5,
              py: 0.25,
            }}
          >
            {sparse ? (
              <>
                <Grid item xs={4}><CellText>{item.lh_object_name}</CellText></Grid>
                <Grid item xs={4}><CellText>{item.rel_type_name}</CellText></Grid>
                <Grid item xs={4}><CellText>{item.rh_object_name}</CellText></Grid>
              </>
            ) : (
              <>
                <Grid item xs={1}><CellText>{item.lh_object_uid}</CellText></Grid>
                <Grid item xs={3}><CellText>{item.lh_object_name}</CellText></Grid>
                <Grid item xs={1}><CellText>{item.rel_type_uid}</CellText></Grid>
                <Grid item xs={3}><CellText>{item.rel_type_name}</CellText></Grid>
                <Grid item xs={1}><CellText>{item.rh_object_uid}</CellText></Grid>
                <Grid item xs={3}><CellText>{item.rh_object_name}</CellText></Grid>
              </>
            )}
          </Grid>
        ))}
      </Box>
    </Stack>
  );
};

export default WorkflowFactsVisualizer;
