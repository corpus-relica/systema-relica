import React from 'react';
import { PanelChrome, UIDChip } from '../shared';

interface MinimalMixedPanelProps {
  selectedNodes: number[];
  selectedEdges: number[];
}

/**
 * MinimalMixedPanel - shows a simple list of mixed selections
 * Minimal implementation as requested - detailed views come later
 */
export const MinimalMixedPanel: React.FC<MinimalMixedPanelProps> = ({
  selectedNodes,
  selectedEdges
}) => {
  const totalCount = selectedNodes.length + selectedEdges.length;

  return (
    <PanelChrome 
      title="Mixed Selection"
      subtitle={`${totalCount} items selected`}
    >
      <div style={{ padding: '1rem' }}>
        {selectedNodes.length > 0 && (
          <div style={{ marginBottom: '1rem' }}>
            <h4 style={{ margin: '0 0 0.5rem 0', color: '#666' }}>
              Entities ({selectedNodes.length})
            </h4>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              {selectedNodes.map(uid => (
                <UIDChip key={`node-${uid}`} uid={uid} label="Entity" />
              ))}
            </div>
          </div>
        )}

        {selectedEdges.length > 0 && (
          <div>
            <h4 style={{ margin: '0 0 0.5rem 0', color: '#666' }}>
              Facts ({selectedEdges.length})
            </h4>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              {selectedEdges.map(uid => (
                <UIDChip key={`edge-${uid}`} uid={uid} label="Fact" />
              ))}
            </div>
          </div>
        )}

        <div style={{ 
          marginTop: '1rem', 
          padding: '0.5rem', 
          backgroundColor: '#f5f5f5', 
          borderRadius: '4px',
          fontSize: '0.9em',
          color: '#666'
        }}>
          <em>Mixed selection panel - detailed views coming in future updates</em>
        </div>
      </div>
    </PanelChrome>
  );
};