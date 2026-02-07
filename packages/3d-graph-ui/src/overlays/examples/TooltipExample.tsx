import React, { useState } from 'react';
import { useOverlay } from '../hooks/useOverlay';
import { OverlayDefinition } from '../types';

/**
 * Simple tooltip component for overlay system examples
 */
interface TooltipProps {
  title: string;
  content: string;
  nodeId?: string;
}

const TooltipComponent: React.FC<TooltipProps> = ({ title, content, nodeId }) => (
  <div className="overlay-tooltip">
    <div className="tooltip-title" style={{ fontWeight: 'bold', marginBottom: '4px' }}>
      {title}
    </div>
    <div className="tooltip-content">
      {content}
    </div>
    {nodeId && (
      <div className="tooltip-meta" style={{ 
        fontSize: '10px', 
        opacity: 0.7, 
        marginTop: '4px' 
      }}>
        Node ID: {nodeId}
      </div>
    )}
  </div>
);

/**
 * Example component demonstrating tooltip overlay usage
 */
export const TooltipExample: React.FC = () => {
  const [mousePosition, setMousePosition] = useState({ x: 0, y: 0 });
  const [isVisible, setIsVisible] = useState(false);

  // Basic tooltip overlay
  const tooltipOverlay = useOverlay({
    type: 'html',
    content: (
      <TooltipComponent 
        title="Basic Tooltip"
        content="This is a simple HTML overlay tooltip that follows the mouse cursor."
      />
    ),
    position: {
      anchor: 'screen',
      coordinates: mousePosition,
      offset: { x: 10, y: -30 } // Offset to avoid cursor overlap
    },
    visible: isVisible,
    className: 'overlay-fade-in'
  });

  // Handle mouse movement to update tooltip position
  const handleMouseMove = (event: React.MouseEvent) => {
    setMousePosition({ x: event.clientX, y: event.clientY });
    setIsVisible(true);
  };

  const handleMouseLeave = () => {
    setIsVisible(false);
  };

  return (
    <div style={{ padding: '20px' }}>
      <h3>Tooltip Overlay Example</h3>
      <div 
        style={{
          width: '300px',
          height: '200px',
          border: '2px dashed #ccc',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          backgroundColor: '#f9f9f9'
        }}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
      >
        Move your mouse here to see the tooltip
      </div>
      
      <div style={{ marginTop: '20px', fontSize: '14px', color: '#666' }}>
        <p>This example demonstrates:</p>
        <ul>
          <li>HTML overlay creation with useOverlay hook</li>
          <li>Screen-space positioning that follows the mouse</li>
          <li>Dynamic visibility control</li>
          <li>CSS styling with overlay classes</li>
          <li>Position offset for better UX</li>
        </ul>
      </div>
    </div>
  );
};

/**
 * Advanced tooltip example with world-space positioning
 */
interface WorldTooltipExampleProps {
  nodePosition?: { x: number; y: number; z: number };
  nodeData?: {
    id: number;
    name: string;
    connections: number;
  };
}

export const WorldTooltipExample: React.FC<WorldTooltipExampleProps> = ({
  nodePosition = { x: 0, y: 0, z: 0 },
  nodeData = { id: 1, name: 'Sample Node', connections: 3 }
}) => {
  const [isHovered, setIsHovered] = useState(false);

  // World-space positioned tooltip
  const worldTooltip = useOverlay({
    type: 'html',
    content: (
      <TooltipComponent 
        title={nodeData.name}
        content={`Connections: ${nodeData.connections}`}
        nodeId={nodeData.id.toString()}
      />
    ),
    position: {
      anchor: 'world',
      coordinates: nodePosition,
      offset: { x: 20, y: -50, z: 0 } // Offset above and to the right
    },
    visible: isHovered,
    className: 'overlay-slide-in'
  });

  return (
    <div style={{ padding: '20px' }}>
      <h3>World-Space Tooltip Example</h3>
      <div 
        style={{
          padding: '10px',
          border: '1px solid #ddd',
          borderRadius: '4px',
          backgroundColor: isHovered ? '#e3f2fd' : 'white',
          cursor: 'pointer',
          transition: 'background-color 0.2s'
        }}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        Hover to show world-positioned tooltip for "{nodeData.name}"
      </div>
      
      <div style={{ marginTop: '20px', fontSize: '14px', color: '#666' }}>
        <p>This example demonstrates:</p>
        <ul>
          <li>World-space positioning relative to 3D coordinates</li>
          <li>Tooltip anchored to a specific point in 3D space</li>
          <li>Automatic screen-space conversion</li>
          <li>Hover-based visibility control</li>
          <li>Animation with CSS classes</li>
        </ul>
        <p><strong>Position:</strong> {JSON.stringify(nodePosition)}</p>
      </div>
    </div>
  );
};

/**
 * Interactive tooltip with overlay controls
 */
export const InteractiveTooltipExample: React.FC = () => {
  const [position, setPosition] = useState({ x: 150, y: 100 });
  const [isVisible, setIsVisible] = useState(true);

  const interactiveTooltip = useOverlay({
    type: 'html',
    content: (
      <div className="overlay-panel" style={{ minWidth: '200px' }}>
        <h4 style={{ margin: '0 0 10px 0' }}>Interactive Tooltip</h4>
        <p style={{ margin: '0 0 10px 0', fontSize: '14px' }}>
          This tooltip can be controlled programmatically.
        </p>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button 
            style={{ 
              padding: '4px 8px', 
              fontSize: '12px',
              border: '1px solid #ddd',
              borderRadius: '2px',
              backgroundColor: 'white',
              cursor: 'pointer'
            }}
            onClick={() => interactiveTooltip.hide()}
          >
            Hide
          </button>
          <button 
            style={{ 
              padding: '4px 8px', 
              fontSize: '12px',
              border: '1px solid #007bff',
              borderRadius: '2px',
              backgroundColor: '#007bff',
              color: 'white',
              cursor: 'pointer'
            }}
            onClick={() => {
              setPosition({ 
                x: Math.random() * 300 + 50, 
                y: Math.random() * 200 + 50 
              });
            }}
          >
            Move
          </button>
        </div>
      </div>
    ),
    position: {
      anchor: 'screen',
      coordinates: position
    },
    visible: isVisible
  });

  return (
    <div style={{ padding: '20px' }}>
      <h3>Interactive Tooltip Example</h3>
      
      <div style={{ marginBottom: '20px' }}>
        <button 
          style={{ 
            padding: '8px 16px', 
            marginRight: '10px',
            border: '1px solid #007bff',
            borderRadius: '4px',
            backgroundColor: isVisible ? '#dc3545' : '#28a745',
            color: 'white',
            cursor: 'pointer'
          }}
          onClick={() => setIsVisible(!isVisible)}
        >
          {isVisible ? 'Hide' : 'Show'} Tooltip
        </button>
        
        <button 
          style={{ 
            padding: '8px 16px', 
            marginRight: '10px',
            border: '1px solid #6c757d',
            borderRadius: '4px',
            backgroundColor: '#6c757d',
            color: 'white',
            cursor: 'pointer'
          }}
          onClick={() => {
            const newPos = { 
              x: Math.random() * 400 + 50, 
              y: Math.random() * 300 + 50 
            };
            setPosition(newPos);
          }}
        >
          Random Position
        </button>

        <button 
          style={{ 
            padding: '8px 16px',
            border: '1px solid #fd7e14',
            borderRadius: '4px',
            backgroundColor: '#fd7e14',
            color: 'white',
            cursor: 'pointer'
          }}
          onClick={() => {
            interactiveTooltip.update({ 
              className: 'overlay-fade-in',
              style: { 
                transform: 'scale(1.1)',
                transition: 'transform 0.2s'
              }
            });
            setTimeout(() => {
              interactiveTooltip.update({ 
                style: { 
                  transform: 'scale(1)',
                  transition: 'transform 0.2s'
                }
              });
            }, 200);
          }}
        >
          Animate
        </button>
      </div>
      
      <div style={{ fontSize: '14px', color: '#666' }}>
        <p>This example demonstrates:</p>
        <ul>
          <li>Programmatic overlay control with overlay.update(), hide(), show()</li>
          <li>Interactive content within overlays</li>
          <li>Dynamic position updates</li>
          <li>CSS animation and styling updates</li>
          <li>Complex overlay content with buttons and interactions</li>
        </ul>
        <p><strong>Current Position:</strong> x: {position.x}, y: {position.y}</p>
        <p><strong>Overlay ID:</strong> {interactiveTooltip.id}</p>
      </div>
    </div>
  );
};