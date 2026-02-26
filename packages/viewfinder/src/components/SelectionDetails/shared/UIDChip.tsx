import React, { useState, useCallback } from 'react';
import { Box, Typography, Tooltip, Snackbar, Alert } from '@mui/material';
import { ContentCopy as CopyIcon } from '@mui/icons-material';
import { UIDChipProps } from './types';
import { componentStyles } from './styles';

/**
 * UIDChip displays UIDs in a consistent, copyable format.
 * 
 * Features:
 * - Monospace font for UID readability
 * - Click-to-copy functionality
 * - Visual feedback on copy success
 * - Optional label prefix
 * - Tooltip with full UID for long numbers
 */
export const UIDChip: React.FC<UIDChipProps> = ({
  uid,
  label,
  copyable = true,
}) => {
  const [copied, setCopied] = useState(false);
  
  const handleCopy = useCallback(async () => {
    if (!copyable) return;
    
    try {
      await navigator.clipboard.writeText(uid.toString());
      setCopied(true);
    } catch (err) {
      console.error('Failed to copy UID:', err);
      // Fallback for older browsers
      const textArea = document.createElement('textarea');
      textArea.value = uid.toString();
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand('copy');
      document.body.removeChild(textArea);
      setCopied(true);
    }
  }, [uid, copyable]);
  
  const handleSnackbarClose = useCallback(() => {
    setCopied(false);
  }, []);
  
  const displayText = label ? `${label}: ${uid}` : uid.toString();
  
  const chipContent = (
    <Box
      sx={{
        ...componentStyles.uidChip,
        cursor: copyable ? 'pointer' : 'default',
        '&:hover': copyable ? componentStyles.uidChip['&:hover'] : {},
      }}
      onClick={handleCopy}
    >
      <Typography
        variant="body2"
        sx={{
          fontSize: 'inherit',
          fontFamily: 'inherit',
          color: 'inherit',
        }}
      >
        {displayText}
      </Typography>
      
      {copyable && (
        <CopyIcon
          sx={{
            fontSize: '0.75rem',
            opacity: 0.6,
            transition: 'opacity 0.2s',
          }}
        />
      )}
    </Box>
  );
  
  return (
    <>
      {copyable ? (
        <Tooltip 
          title={`Click to copy UID: ${uid}`}
          placement="top"
        >
          {chipContent}
        </Tooltip>
      ) : (
        chipContent
      )}
      
      {/* Copy success notification */}
      <Snackbar
        open={copied}
        autoHideDuration={2000}
        onClose={handleSnackbarClose}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert
          onClose={handleSnackbarClose}
          severity="success"
          variant="filled"
          sx={{ fontSize: '0.75rem' }}
        >
          UID {uid} copied to clipboard
        </Alert>
      </Snackbar>
    </>
  );
};