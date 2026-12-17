import React from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import {
  EntityRefLink,
  EntityRefList,
  NamedRef,
} from "../shared/EntityRefList";

interface AspectValue extends NamedRef {
  kind: "quality" | "number";
  unit: NamedRef | null;
}

interface IndividualAspectDetailsProps {
  possessed_by?: NamedRef[];
  qualification_value?: AspectValue | null;
  [key: string]: any;
}

/**
 * An individual aspect: what possesses it, and its value, a quality or a
 * number with its unit, shown as stored (#1156).
 */
const IndividualAspectDetails: React.FC<IndividualAspectDetailsProps> = ({
  possessed_by,
  qualification_value,
}) => (
  <>
    <EntityRefList title="Aspect of" refs={possessed_by} />
    <Box>
      <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
        Value
      </Typography>
      {qualification_value ? (
        <Typography variant="body2" sx={{ ml: 1 }}>
          <EntityRefLink entity={qualification_value} />
          {qualification_value.unit && (
            <>
              {" "}
              <EntityRefLink entity={qualification_value.unit} />
            </>
          )}
        </Typography>
      ) : (
        <Typography
          variant="body2"
          sx={{ ml: 1, fontStyle: "italic", opacity: 0.5 }}
        >
          None
        </Typography>
      )}
    </Box>
  </>
);

export default IndividualAspectDetails;
