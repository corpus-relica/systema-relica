import React from "react";
import { Breadcrumbs, Typography } from "@mui/material";
import NavigateNextIcon from "@mui/icons-material/NavigateNext";
import type { FrameSummary } from "@relica/types";

interface StackBreadcrumbProps {
  stack: FrameSummary[];
}

/**
 * Renders the procedure execution stack as breadcrumbs.
 * Only visible when stack.length > 1 (nested procedure active).
 * Active frame (last item) is rendered bold.
 */
export const StackBreadcrumb: React.FC<StackBreadcrumbProps> = ({ stack }) => {
  if (stack.length <= 1) return null;

  return (
    <Breadcrumbs
      separator={<NavigateNextIcon fontSize="small" />}
      sx={{ mb: 2 }}
    >
      {stack.map((frame, idx) => {
        const isActive = idx === stack.length - 1;
        return (
          <Typography
            key={frame.frameId}
            variant="body2"
            color={isActive ? "text.primary" : "text.secondary"}
            fontWeight={isActive ? 700 : 400}
          >
            {frame.label}
          </Typography>
        );
      })}
    </Breadcrumbs>
  );
};
