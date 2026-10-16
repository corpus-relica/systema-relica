import React from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { EntityRefLink, NamedRef } from "./EntityRefList";

export interface InformationStatus extends NamedRef {
  value: NamedRef | null;
}

/** A status by its value's name ("under review"), else the aspect's name. */
export const statusText = (status: InformationStatus) =>
  status.value?.name || status.name;

interface InformationStatusSectionProps {
  status?: InformationStatus | null;
  /** The version the status was read from, when it isn't the thing's own. */
  of?: NamedRef;
  /** Show nothing when there is no status, instead of "None". */
  hideWhenNone?: boolean;
}

/**
 * A piece of information's status: the aspect it has (self > 1727 >
 * aspect), shown by its value (aspect > 5020 > quality) when it has one.
 */
export const InformationStatusSection: React.FC<
  InformationStatusSectionProps
> = ({ status, of, hideWhenNone }) => {
  if (!status && hideWhenNone) return null;
  return (
    <Box>
      <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
        Status
      </Typography>
      {status ? (
        <Typography variant="body2" sx={{ ml: 1 }}>
          <EntityRefLink entity={status.value ?? status} />
          {of && (
            <>
              {" "}
              (of <EntityRefLink entity={of} />)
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
  );
};
