import React from 'react';
import { PanelChrome } from '../shared';

interface NullPanelProps {
  message?: string;
}

/**
 * NullPanel - shown when there's no selection or incompatible selection
 * Graceful handling without errors
 */
export const NullPanel: React.FC<NullPanelProps> = ({ 
  message = "No selection" 
}) => {
  return (
    <PanelChrome 
      title="Selection Details"
      subtitle="Nothing selected"
    >
      <div style={{ 
        textAlign: 'center', 
        color: '#666', 
        padding: '2rem',
        fontStyle: 'italic'
      }}>
        {message}
      </div>
    </PanelChrome>
  );
};