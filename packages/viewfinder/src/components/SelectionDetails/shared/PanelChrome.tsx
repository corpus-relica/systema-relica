import React from 'react';
import { Box, Typography, IconButton, Stack } from '@mui/material';
import { Close as CloseIcon } from '@mui/icons-material';
import { PanelChromeProps } from './types';
import { panelStyles } from './styles';
import { HOVER_HIGHLIGHT } from '../../../tokens';

/**
 * PanelChrome provides consistent header, layout, and action patterns for all selection detail panels.
 * 
 * Features:
 * - Standardized header with title, subtitle, and close button
 * - Flexible action button area
 * - Consistent layout and spacing
 * - Dark theme styling matching existing panel design
 */
export const PanelChrome: React.FC<PanelChromeProps> = ({
  title,
  subtitle,
  onClose,
  actions = [],
  children,
}) => {
  return (
    <Box sx={panelStyles.container}>
      {/* Header */}
      <Box sx={panelStyles.header}>
        <Box sx={{ flex: 1 }}>
          <Typography variant="h6" sx={{ fontSize: '1rem', fontWeight: 600 }}>
            {title}
          </Typography>
          {subtitle && (
            <Typography 
              variant="body2" 
              sx={{ 
                fontSize: '0.75rem', 
                opacity: 0.7,
                marginTop: 0.25,
              }}
            >
              {subtitle}
            </Typography>
          )}
        </Box>
        
        {/* Action buttons */}
        {(actions.length > 0 || onClose) && (
          <Stack direction="row" spacing={0.5} alignItems="center">
            {actions.map((action, index) => (
              <Box key={index}>{action}</Box>
            ))}
            
            {onClose && (
              <IconButton
                onClick={onClose}
                size="small"
                sx={{ 
                  color: 'white',
                  '&:hover': {
                    backgroundColor: HOVER_HIGHLIGHT,
                  },
                }}
              >
                <CloseIcon fontSize="small" />
              </IconButton>
            )}
          </Stack>
        )}
      </Box>

      {/* Content */}
      <Box sx={panelStyles.content}>
        {children}
      </Box>
    </Box>
  );
};