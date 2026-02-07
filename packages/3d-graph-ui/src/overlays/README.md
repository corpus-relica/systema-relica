# Overlay System Documentation

The Overlay System provides multi-layer rendering capabilities for the 3D graph visualization, enabling HTML, 3D, and WebGL overlays to be displayed on top of the existing React Three Fiber scene.

## Overview

The overlay system is designed around several core principles:

- **Layer Management**: Centralized management of overlay layers with lifecycle controls
- **React Integration**: Full React hooks and context patterns for seamless integration
- **Multi-Format Support**: HTML (via portals), 3D (via React Three Fiber), and WebGL overlays
- **Performance-First**: Built-in performance monitoring and optimization strategies
- **Positioning Flexibility**: Both screen-space and world-space positioning support

## Core Components

### OverlayManager

The central overlay management class powered by MobX for reactive state management.

```typescript
import { OverlayManager } from '@relica/3d-graph-ui/overlays';

const manager = new OverlayManager();

// Add a layer
const layerId = manager.addLayer({
  type: 'html',
  content: <div>Hello World</div>,
  position: {
    anchor: 'screen',
    coordinates: { x: 100, y: 100 }
  }
});

// Update layer
manager.updateLayer(layerId, { visible: false });

// Remove layer
manager.removeLayer(layerId);
```

### OverlayProvider & Context

React context provider that makes the overlay system available throughout your component tree.

```typescript
import { OverlayProvider } from '@relica/3d-graph-ui/overlays';

function App() {
  return (
    <OverlayProvider>
      <YourComponents />
    </OverlayProvider>
  );
}
```

### OverlayRenderer

The rendering component that handles both HTML and 3D overlay rendering.

```typescript
import { OverlayRenderer } from '@relica/3d-graph-ui/overlays';

// Place outside your Canvas component
<Canvas>
  <YourScene />
</Canvas>
<OverlayRenderer />
```

## React Hooks

### useOverlay

Primary hook for managing individual overlays with full lifecycle control.

```typescript
import { useOverlay } from '@relica/3d-graph-ui/overlays';

function MyComponent() {
  const tooltip = useOverlay({
    type: 'html',
    content: <div className="tooltip">Node Information</div>,
    position: {
      anchor: 'world',
      coordinates: { x: nodeX, y: nodeY, z: nodeZ },
      offset: { x: 10, y: -20, z: 0 }
    },
    visible: true,
    interactive: false
  });

  // Control the overlay
  const showTooltip = () => tooltip.show();
  const hideTooltip = () => tooltip.hide();
  const removeTooltip = () => tooltip.remove();
  
  return <div>...</div>;
}
```

### useOverlays

Hook for managing multiple overlays as a group.

```typescript
import { useOverlays } from '@relica/3d-graph-ui/overlays';

function MultiOverlayComponent() {
  const overlays = useOverlays([
    { type: 'html', content: <div>Overlay 1</div> },
    { type: 'html', content: <div>Overlay 2</div> },
    { type: '3d', content: new THREE.Mesh(geometry, material) }
  ]);

  const showAll = () => overlays.forEach(overlay => overlay.show());
  const hideAll = () => overlays.forEach(overlay => overlay.hide());
  
  return <div>...</div>;
}
```

### useConditionalOverlay

Hook for overlays that should be shown/hidden based on conditions.

```typescript
import { useConditionalOverlay } from '@relica/3d-graph-ui/overlays';

function ConditionalTooltip({ node, isHovered }) {
  const hoverTooltip = useConditionalOverlay(
    isHovered, // condition
    {
      type: 'html',
      content: <div>Node: {node.name}</div>,
      position: {
        anchor: 'world',
        coordinates: node.position
      }
    }
  );

  return null; // This component only manages the overlay
}
```

## 3D Overlay Components

Pre-built 3D overlay components for common use cases.

### HighlightRing

```typescript
import { HighlightRing } from '@relica/3d-graph-ui/overlays/components';

const ring = useOverlay({
  type: '3d',
  content: <HighlightRing 
    position={[x, y, z]} 
    color="yellow" 
    animated={true} 
  />,
  position: {
    anchor: 'world',
    coordinates: { x, y, z }
  }
});
```

### Badge3D

```typescript
import { Badge3D } from '@relica/3d-graph-ui/overlays/components';

const badge = useOverlay({
  type: '3d',
  content: <Badge3D 
    position={[x, y, z]} 
    text="New" 
    color="#28a745" 
  />,
  position: {
    anchor: 'world',
    coordinates: { x, y, z }
  }
});
```

### GlowEffect

```typescript
import { GlowEffect } from '@relica/3d-graph-ui/overlays/components';

const glow = useOverlay({
  type: '3d',
  content: <GlowEffect 
    position={[x, y, z]} 
    intensity={0.8} 
    color="#ff6b35" 
  />,
  position: {
    anchor: 'world',
    coordinates: { x, y, z }
  }
});
```

## Graph Integration

### useGraphOverlays

Hook that integrates with the existing graph state for common overlay patterns.

```typescript
import { useGraphOverlays } from '@relica/3d-graph-ui/overlays';

function GraphWithOverlays() {
  const { 
    selectedNodeTooltip, 
    hoveredNodeTooltip,
    getNodePosition,
    getNodeData 
  } = useGraphOverlays(true); // enabled

  // Overlays are automatically managed based on graph state
  return <div>Graph renders overlays automatically</div>;
}
```

### useAdvancedGraphOverlays

```typescript
import { useAdvancedGraphOverlays } from '@relica/3d-graph-ui/overlays';

function AdvancedGraphOverlays() {
  const { 
    connectionIndicators,
    nodeCountBadge,
    connectedNodeCount,
    totalNodes,
    totalEdges 
  } = useAdvancedGraphOverlays({
    enabled: true,
    showConnections: true,
    showBadges: true
  });

  return <div>Stats: {totalNodes} nodes, {totalEdges} edges</div>;
}
```

## Positioning System

### Screen-Space Positioning

Coordinates relative to the canvas viewport.

```typescript
const screenOverlay = useOverlay({
  type: 'html',
  content: <div>Fixed Position</div>,
  position: {
    anchor: 'screen',
    coordinates: { x: 100, y: 50 }, // pixels from top-left
    offset: { x: 10, y: -5 } // fine-tuning
  }
});
```

### World-Space Positioning

Coordinates in the 3D scene space, automatically converted to screen coordinates.

```typescript
const worldOverlay = useOverlay({
  type: 'html',
  content: <div>Follows 3D Object</div>,
  position: {
    anchor: 'world',
    coordinates: { x: nodeX, y: nodeY, z: nodeZ },
    offset: { x: 20, y: -30, z: 0 }
  }
});
```

### Position Utilities

```typescript
import { 
  worldToScreen, 
  screenToWorld, 
  clampToViewport,
  animatePosition 
} from '@relica/3d-graph-ui/overlays/utils';

// Convert world coordinates to screen coordinates
const screenPos = worldToScreen(
  { x: 10, y: 5, z: 0 }, 
  camera, 
  { width: 800, height: 600 }
);

// Animate position changes
animatePosition(
  currentPos,
  targetPos,
  duration,
  'easeInOut',
  (pos) => updateOverlayPosition(pos)
);
```

## Performance Monitoring

### useOverlayPerformance

Hook for monitoring overlay system performance.

```typescript
import { useOverlayPerformance } from '@relica/3d-graph-ui/overlays';

function PerformanceMonitor() {
  const metrics = useOverlayPerformance();
  
  return (
    <div>
      <div>Overlays: {metrics.layerCount}</div>
      <div>Memory: {(metrics.memoryEstimate / 1024).toFixed(1)}KB</div>
      <div>Last Op: {metrics.lastOperationTime.toFixed(2)}ms</div>
      {metrics.warnings.map(warning => (
        <div key={warning.type} className="warning">
          {warning.message}
        </div>
      ))}
    </div>
  );
}
```

### Performance Baseline System

```typescript
import { 
  establishPerformanceBaseline,
  checkPerformanceHealth,
  getDeviceCapabilities 
} from '@relica/3d-graph-ui/overlays/utils';

// Establish baseline on app initialization
const baseline = await establishPerformanceBaseline();

// Check if current performance is healthy
const health = checkPerformanceHealth(currentMetrics, baseline);

// Get device capability information
const capabilities = getDeviceCapabilities();
console.log(`Device category: ${capabilities.category}`); // 'high', 'medium', 'low'
```

## CSS Styling

### Auto-Generated Styles

The overlay system automatically generates CSS for proper layering and isolation.

```typescript
import { generateOverlayCSS, generateResponsiveCSS } from '@relica/3d-graph-ui/overlays/utils';

// Generate layer-specific styles
const layerCSS = generateOverlayCSS('my-layer-id', {
  zIndex: 1000,
  interactive: true
});

// Generate responsive styles
const responsiveCSS = generateResponsiveCSS({
  mobile: { fontSize: '12px' },
  tablet: { fontSize: '14px' },
  desktop: { fontSize: '16px' }
});
```

### Pre-Built Component Styles

```css
/* Available CSS classes */
.overlay-tooltip { /* Basic tooltip styling */ }
.overlay-panel { /* Panel/modal styling */ }
.overlay-badge { /* Badge/label styling */ }

.overlay-fade-in { /* Fade in animation */ }
.overlay-slide-in { /* Slide in animation */ }
.overlay-bounce-in { /* Bounce in animation */ }
```

## Examples

### Basic Tooltip

```typescript
function NodeTooltip({ node, visible }) {
  const tooltip = useConditionalOverlay(visible, {
    type: 'html',
    content: (
      <div className="overlay-tooltip">
        <strong>{node.name}</strong>
        <div>ID: {node.id}</div>
        <div>Type: {node.type}</div>
      </div>
    ),
    position: {
      anchor: 'world',
      coordinates: node.position,
      offset: { x: 20, y: -30, z: 0 }
    },
    className: 'overlay-fade-in'
  });

  return null;
}
```

### 3D Highlight System

```typescript
function NodeHighlight({ selectedNode }) {
  const highlight = useConditionalOverlay(!!selectedNode, {
    type: '3d',
    content: (
      <HighlightRing
        position={selectedNode?.position}
        color="#ffd700"
        animated={true}
        pulseSpeed={2}
      />
    ),
    position: {
      anchor: 'world',
      coordinates: selectedNode?.position || { x: 0, y: 0, z: 0 }
    }
  });

  return null;
}
```

### Performance-Conscious Multiple Overlays

```typescript
function PerformantOverlaySystem({ nodes, maxOverlays = 10 }) {
  const performance = useOverlayPerformance();
  
  // Limit overlays based on performance
  const visibleNodes = useMemo(() => {
    if (performance.layerCount >= maxOverlays) {
      return nodes.slice(0, maxOverlays);
    }
    return nodes;
  }, [nodes, performance.layerCount, maxOverlays]);

  const overlays = useOverlays(
    visibleNodes.map(node => ({
      type: 'html',
      content: <NodeTooltip node={node} />,
      position: {
        anchor: 'world',
        coordinates: node.position
      }
    }))
  );

  useEffect(() => {
    if (performance.warnings.length > 0) {
      console.warn('Overlay performance warnings:', performance.warnings);
    }
  }, [performance.warnings]);

  return null;
}
```

## Integration with Existing GraphRenderer

The overlay system integrates seamlessly with the existing 3D graph:

```typescript
// App.tsx
function App(props) {
  return (
    <OverlayProvider>
      <Canvas>
        <GraphRenderer enableOverlays={true} />
      </Canvas>
      <OverlayRenderer />
    </OverlayProvider>
  );
}

// In your components
function MyGraphComponent() {
  const { selectedNode, hoveredNode } = useStores();
  
  // Basic integration - tooltips appear automatically
  const graphOverlays = useGraphOverlays(true);
  
  // Advanced integration - custom overlays
  const customHighlight = useConditionalOverlay(!!selectedNode, {
    type: '3d',
    content: <CustomHighlightEffect />,
    position: {
      anchor: 'world',
      coordinates: selectedNode?.position || { x: 0, y: 0, z: 0 }
    }
  });

  return <div>Your graph components...</div>;
}
```

## Best Practices

### Performance

1. **Limit Active Overlays**: Keep overlay count under 10 for optimal performance
2. **Use Conditional Rendering**: Only create overlays when needed with `useConditionalOverlay`
3. **Monitor Performance**: Use `useOverlayPerformance` to track system health
4. **Optimize Content**: Keep overlay content lightweight and avoid complex React trees

### Positioning

1. **Choose Appropriate Anchor**: Use `world` for 3D-attached overlays, `screen` for fixed UI
2. **Account for Camera Movement**: World-space overlays automatically follow 3D objects
3. **Add Appropriate Offsets**: Prevent overlays from obscuring their target objects
4. **Test Edge Cases**: Verify overlay behavior at viewport boundaries

### Styling

1. **Use CSS Classes**: Leverage pre-built overlay classes for consistency
2. **Respect Z-Index**: The system manages z-index automatically, but custom values are supported
3. **Responsive Design**: Consider different screen sizes and device capabilities
4. **Animation Performance**: Use CSS transforms over position changes for smooth animations

### Memory Management

1. **Clean Up Properly**: Hooks automatically handle cleanup, but manual management should call `remove()`
2. **Avoid Memory Leaks**: Don't store overlay references longer than necessary
3. **Monitor Memory Usage**: Use performance metrics to track memory consumption
4. **Batch Operations**: Use `useOverlays` for multiple related overlays

## Troubleshooting

### Common Issues

**Overlays Not Appearing**
- Ensure `OverlayProvider` wraps your components
- Verify `OverlayRenderer` is rendered outside the Canvas
- Check that overlay is `visible: true`

**Performance Issues**
- Reduce overlay count below recommended limits
- Use `useOverlayPerformance` to identify bottlenecks
- Optimize overlay content complexity

**Positioning Problems**
- Verify camera and renderer are available for world-to-screen conversion
- Check coordinate system alignment between 3D scene and overlay positions
- Test with both `screen` and `world` anchor types

**React Integration Issues**
- Ensure React Three Fiber scene is properly configured
- Verify MobX observers are correctly applied
- Check for circular dependency issues with dynamic imports

### Debug Mode

Enable debug mode for detailed logging:

```typescript
const overlayManager = new OverlayManager({ debug: true });

// Or use the debug validator
import { createDebugValidator } from '@relica/3d-graph-ui/overlays';
const debugValidator = createDebugValidator(true);
```

### Performance Debugging

```typescript
const baseline = await establishPerformanceBaseline();
console.log('Performance baseline:', baseline);

// Monitor performance continuously
const performanceMonitor = useOverlayPerformance();
useEffect(() => {
  console.log('Current performance:', performanceMonitor);
}, [performanceMonitor]);
```

## API Reference

For complete API documentation, see the individual component and hook source files:

- **Core**: [`types.ts`](./types.ts), [`OverlayManager.ts`](./OverlayManager.ts)
- **React**: [`OverlayProvider.tsx`](./OverlayProvider.tsx), [`hooks/`](./hooks/)
- **Components**: [`OverlayRenderer.tsx`](./OverlayRenderer.tsx), [`components/`](./components/)
- **Utilities**: [`utils/`](./utils/)
- **Examples**: [`examples/`](./examples/)