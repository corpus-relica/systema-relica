import React from 'react';
import { Box, Typography, Tooltip, CircularProgress } from '@mui/material';
import { 
  CheckCircle as SuccessIcon,
  Error as ErrorIcon,
  Warning as WarningIcon,
  Info as InfoIcon,
} from '@mui/icons-material';
import { ValidationIndicatorProps } from './types';
import { statusColors, componentStyles } from './styles';

// Icon mapping for validation status
const statusIcons = {
  loading: CircularProgress,
  success: SuccessIcon,
  error: ErrorIcon,
  warning: WarningIcon,
} as const;

/**
 * ValidationIndicator shows status with appropriate icons and colors.
 * 
 * Features:
 * - Status-specific icons and colors
 * - Loading spinner for async operations
 * - Optional message and tooltip text
 * - Consistent styling across all validation states
 * - Accessibility support with proper ARIA labels
 */
export const ValidationIndicator: React.FC<ValidationIndicatorProps> = ({
  status,
  message,
  tooltip,
}) => {
  const IconComponent = statusIcons[status];
  const statusColor = statusColors[status];

  const getAriaLabel = () => {
    switch (status) {
      case 'loading':
        return 'Loading...';
      case 'success':
        return 'Success';
      case 'error':
        return 'Error';
      case 'warning':
        return 'Warning';
      default:
        return 'Status indicator';
    }
  };

  const indicatorContent = (
    <Box
      sx={{
        ...componentStyles.validationIndicator,
        color: statusColor,
      }}
      role="status"
      aria-label={getAriaLabel()}
    >
      {status === 'loading' ? (
        <CircularProgress
          size={12}
          sx={{ color: statusColor }}
        />
      ) : (
        <IconComponent
          sx={{
            fontSize: '0.875rem',
            color: statusColor,
          }}
        />
      )}

      {message && (
        <Typography
          variant="body2"
          sx={{
            fontSize: 'inherit',
            color: 'inherit',
          }}
        >
          {message}
        </Typography>
      )}
    </Box>
  );

  // Wrap with tooltip if provided
  if (tooltip) {
    return (
      <Tooltip 
        title={tooltip} 
        placement="top"
        arrow
      >
        <span>{indicatorContent}</span>
      </Tooltip>
    );
  }

  return indicatorContent;
};