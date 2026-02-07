import React, { useState, useMemo } from 'react';
import { Mesh, SphereGeometry, MeshBasicMaterial, RingGeometry } from 'three';
import { useOverlay } from '../hooks/useOverlay';
import { HighlightRing, GlowEffect, Badge3D, ConnectionLine, Arrow3D } from '../components/Overlay3D';

/**
 * Example demonstrating 3D highlight overlays
 */
export const HighlightExample: React.FC = () => {
  const [selectedNode, setSelectedNode] = useState<number | null>(null);
  const [glowIntensity, setGlowIntensity] = useState(1.0);

  // Sample node positions for demonstration
  const nodePositions = [
    { id: 1, position: { x: -2, y: 1, z: 0 }, name: 'Node A' },
    { id: 2, position: { x: 2, y: 1, z: 0 }, name: 'Node B' },
    { id: 3, position: { x: 0, y: -1, z: 2 }, name: 'Node C' }
  ];

  // Create highlight ring for selected node
  const highlightRing = useOverlay({
    type: '3d',
    content: (
      <HighlightRing
        radius={1.5}
        color="#00ff00"
        thickness={0.1}
        position={{
          anchor: 'world',
          coordinates: selectedNode 
            ? nodePositions.find(n => n.id === selectedNode)?.position || { x: 0, y: 0, z: 0 }
            : { x: 0, y: 0, z: 0 }
        }}
        animation={{
          rotation: { z: 2 }, // Rotate around Z-axis
          scale: { factor: 1.1, speed: 3 }
        }}
      />
    ),
    visible: selectedNode !== null,
    zIndex: 100
  });

  // Create glow effect
  const glowEffect = useOverlay({
    type: '3d',
    content: (
      <GlowEffect
        size={2.0}
        color="#ffff00"
        intensity={glowIntensity}
        position={{
          anchor: 'world',
          coordinates: { x: 0, y: 0, z: 0 }
        }}
        animation={{
          float: { amplitude: 0.3, speed: 1.5 }
        }}
      />
    ),
    visible: true,
    zIndex: 90
  });

  return (
    <div style={{ padding: '20px' }}>
      <h3>3D Highlight Overlay Example</h3>
      
      <div style={{ marginBottom: '20px' }}>
        <h4>Node Selection</h4>
        <div style={{ display: 'flex', gap: '10px', marginBottom: '10px' }}>
          {nodePositions.map(node => (
            <button
              key={node.id}
              style={{
                padding: '8px 12px',
                border: selectedNode === node.id ? '2px solid #00ff00' : '1px solid #ddd',
                borderRadius: '4px',
                backgroundColor: selectedNode === node.id ? '#e8f5e8' : 'white',
                cursor: 'pointer'
              }}
              onClick={() => setSelectedNode(selectedNode === node.id ? null : node.id)}
            >
              {node.name}
            </button>
          ))}
        </div>
        
        <h4>Glow Intensity</h4>
        <input
          type="range"
          min="0"
          max="2"
          step="0.1"
          value={glowIntensity}
          onChange={(e) => setGlowIntensity(parseFloat(e.target.value))}
          style={{ width: '200px' }}
        />
        <span style={{ marginLeft: '10px' }}>{glowIntensity.toFixed(1)}</span>
      </div>

      <div style={{ fontSize: '14px', color: '#666' }}>
        <p>This example demonstrates:</p>
        <ul>
          <li>3D overlay creation with React Three Fiber components</li>
          <li>Animated highlight ring with rotation and scaling</li>
          <li>Glow effect with floating animation</li>
          <li>World-space positioning for 3D objects</li>
          <li>Dynamic visibility and property updates</li>
          <li>Multiple 3D overlays with different z-indices</li>
        </ul>
        <p><strong>Selected Node:</strong> {selectedNode ? `Node ${selectedNode}` : 'None'}</p>
        <p><strong>Active Overlays:</strong> {(selectedNode ? 1 : 0) + 1}</p>
      </div>
    </div>
  );
};

/**
 * Advanced 3D overlay example with connections and arrows
 */
export const Advanced3DExample: React.FC = () => {
  const [showConnections, setShowConnections] = useState(false);
  const [showArrows, setShowArrows] = useState(false);
  const [showBadges, setShowBadges] = useState(false);

  const nodes = [
    { id: 1, position: { x: -3, y: 0, z: 0 }, name: 'Source' },
    { id: 2, position: { x: 0, y: 2, z: 0 }, name: 'Hub' },
    { id: 3, position: { x: 3, y: 0, z: 0 }, name: 'Target' },
    { id: 4, position: { x: 0, y: -2, z: 0 }, name: 'Support' }
  ];

  const connections = [
    { from: 0, to: 1 }, // Source to Hub
    { from: 1, to: 2 }, // Hub to Target
    { from: 1, to: 3 }, // Hub to Support
  ];

  // Connection lines
  const connectionOverlays = connections.map((connection, index) => 
    useOverlay({
      type: '3d',
      content: (
        <ConnectionLine
          startPosition={nodes[connection.from].position}
          endPosition={nodes[connection.to].position}
          color="#0088ff"
          lineWidth={2}
        />
      ),
      visible: showConnections,
      zIndex: 50
    })
  );

  // Direction arrows
  const arrowOverlays = connections.map((connection, index) => {
    const from = nodes[connection.from].position;
    const to = nodes[connection.to].position;
    const direction = {
      x: to.x - from.x,
      y: to.y - from.y, 
      z: to.z - from.z
    };
    
    return useOverlay({
      type: '3d',
      content: (
        <Arrow3D
          direction={direction}
          length={0.5}
          color="#ff4444"
          position={{
            anchor: 'world',
            coordinates: {
              x: (from.x + to.x) / 2,
              y: (from.y + to.y) / 2,
              z: (from.z + to.z) / 2
            }
          }}
        />
      ),
      visible: showArrows,
      zIndex: 60
    });
  });

  // Node badges
  const badgeOverlays = nodes.map((node, index) => 
    useOverlay({
      type: '3d',
      content: (
        <Badge3D
          text={node.name}
          backgroundColor="#007bff"
          size={0.8}
          position={{
            anchor: 'world',
            coordinates: node.position,
            offset: { x: 0, y: 1.5, z: 0 }
          }}
        />
      ),
      visible: showBadges,
      zIndex: 80
    })
  );

  // Create some sample 3D objects to represent nodes
  const nodeObjects = useMemo(() => {
    return nodes.map(node => {
      const geometry = new SphereGeometry(0.3, 16, 16);
      const material = new MeshBasicMaterial({ color: '#888888' });
      const mesh = new Mesh(geometry, material);
      mesh.position.set(node.position.x, node.position.y, node.position.z);
      return mesh;
    });
  }, []);

  // Node overlays
  const nodeOverlays = nodeObjects.map((mesh, index) => 
    useOverlay({
      type: '3d',
      content: mesh,
      visible: true,
      zIndex: 10
    })
  );

  return (
    <div style={{ padding: '20px' }}>
      <h3>Advanced 3D Overlay Example</h3>
      
      <div style={{ marginBottom: '20px' }}>
        <h4>Overlay Controls</h4>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="checkbox"
              checked={showConnections}
              onChange={(e) => setShowConnections(e.target.checked)}
            />
            Show Connection Lines
          </label>
          
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="checkbox"
              checked={showArrows}
              onChange={(e) => setShowArrows(e.target.checked)}
            />
            Show Direction Arrows
          </label>
          
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="checkbox"
              checked={showBadges}
              onChange={(e) => setShowBadges(e.target.checked)}
            />
            Show Node Badges
          </label>
        </div>
      </div>

      <div style={{ fontSize: '14px', color: '#666' }}>
        <p>This example demonstrates:</p>
        <ul>
          <li>Complex 3D scene composition with multiple overlay types</li>
          <li>Connection lines between 3D points</li>
          <li>Directional arrows with calculated orientations</li>
          <li>3D badges positioned above nodes</li>
          <li>Dynamic overlay visibility controls</li>
          <li>Proper z-index layering for rendering order</li>
          <li>Integration with Three.js mesh objects</li>
        </ul>
        <p><strong>Active Overlays:</strong> {
          nodeOverlays.length + 
          (showConnections ? connectionOverlays.length : 0) +
          (showArrows ? arrowOverlays.length : 0) +
          (showBadges ? badgeOverlays.length : 0)
        }</p>
      </div>
    </div>
  );
};

/**
 * Performance demonstration with many overlays
 */
export const PerformanceExample: React.FC = () => {
  const [overlayCount, setOverlayCount] = useState(10);
  const [animationEnabled, setAnimationEnabled] = useState(true);

  // Generate multiple highlight rings in a grid
  const multipleOverlays = useMemo(() => {
    const overlays = [];
    const gridSize = Math.ceil(Math.sqrt(overlayCount));
    
    for (let i = 0; i < overlayCount; i++) {
      const x = (i % gridSize - gridSize / 2) * 2;
      const z = (Math.floor(i / gridSize) - gridSize / 2) * 2;
      
      overlays.push({
        id: i,
        position: { x, y: 0, z }
      });
    }
    
    return overlays;
  }, [overlayCount]);

  const overlayInstances = multipleOverlays.map((item, index) => 
    useOverlay({
      type: '3d',
      content: (
        <HighlightRing
          radius={0.8}
          color={`hsl(${(index * 360 / overlayCount) % 360}, 70%, 50%)`}
          thickness={0.05}
          position={{
            anchor: 'world',
            coordinates: item.position
          }}
          animation={animationEnabled ? {
            rotation: { y: 1 + (index * 0.1) }, // Varying rotation speeds
            scale: { factor: 1.05, speed: 2 + (index * 0.2) }
          } : undefined}
        />
      ),
      visible: true,
      zIndex: index
    })
  );

  return (
    <div style={{ padding: '20px' }}>
      <h3>Performance Example - Multiple 3D Overlays</h3>
      
      <div style={{ marginBottom: '20px' }}>
        <h4>Overlay Count</h4>
        <input
          type="range"
          min="1"
          max="100"
          value={overlayCount}
          onChange={(e) => setOverlayCount(parseInt(e.target.value))}
          style={{ width: '300px' }}
        />
        <span style={{ marginLeft: '10px' }}>{overlayCount} overlays</span>
        
        <div style={{ marginTop: '10px' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="checkbox"
              checked={animationEnabled}
              onChange={(e) => setAnimationEnabled(e.target.checked)}
            />
            Enable Animations
          </label>
        </div>
      </div>

      <div style={{ fontSize: '14px', color: '#666' }}>
        <p>This example demonstrates:</p>
        <ul>
          <li>Performance with many simultaneous 3D overlays</li>
          <li>Dynamic overlay generation and management</li>
          <li>Color variation across multiple overlays</li>
          <li>Animation performance impact</li>
          <li>Memory usage with varying overlay counts</li>
          <li>Z-index management for many layers</li>
        </ul>
        <p><strong>Performance Notes:</strong></p>
        <ul>
          <li>Each overlay is independently managed</li>
          <li>Animations run at 60fps when possible</li>
          <li>Memory usage scales with overlay count</li>
          <li>Disable animations for better performance with many overlays</li>
        </ul>
      </div>
    </div>
  );
};