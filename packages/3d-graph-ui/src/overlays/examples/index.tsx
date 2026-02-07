import React, { useState } from 'react';
import { OverlayProvider } from '../OverlayProvider';
import { OverlayRenderer } from '../OverlayRenderer';
import { 
  TooltipExample, 
  WorldTooltipExample, 
  InteractiveTooltipExample 
} from './TooltipExample';
import { 
  HighlightExample, 
  Advanced3DExample, 
  PerformanceExample 
} from './HighlightExample';
import { useOverlayPerformance } from '../hooks/useOverlayPerformance';

/**
 * Comprehensive overlay system examples and demonstrations
 */

interface ExampleSection {
  id: string;
  title: string;
  description: string;
  component: React.ComponentType;
  category: 'html' | '3d' | 'performance' | 'integration';
}

const examples: ExampleSection[] = [
  {
    id: 'basic-tooltip',
    title: 'Basic HTML Tooltip',
    description: 'Simple tooltip that follows mouse cursor with screen-space positioning',
    component: TooltipExample,
    category: 'html'
  },
  {
    id: 'world-tooltip',
    title: 'World-Space Tooltip',
    description: 'Tooltip positioned relative to 3D world coordinates',
    component: WorldTooltipExample,
    category: 'html'
  },
  {
    id: 'interactive-tooltip',
    title: 'Interactive Tooltip',
    description: 'Advanced tooltip with controls and programmatic manipulation',
    component: InteractiveTooltipExample,
    category: 'html'
  },
  {
    id: 'highlight-3d',
    title: '3D Highlight Effects',
    description: 'Animated highlight rings and glow effects in 3D space',
    component: HighlightExample,
    category: '3d'
  },
  {
    id: 'advanced-3d',
    title: 'Advanced 3D Overlays',
    description: 'Complex 3D scenes with connections, arrows, and badges',
    component: Advanced3DExample,
    category: '3d'
  },
  {
    id: 'performance-test',
    title: 'Performance Testing',
    description: 'Multiple overlays to demonstrate performance characteristics',
    component: PerformanceExample,
    category: 'performance'
  }
];

/**
 * Performance monitor component for examples
 */
const PerformanceMonitor: React.FC = () => {
  const { metrics, isHealthy, getPerformanceReport } = useOverlayPerformance({
    enabled: true,
    updateInterval: 1000,
    onPerformanceWarning: (metrics, warning) => {
      console.warn('Overlay Performance Warning:', warning, metrics);
    }
  });

  const [showDetails, setShowDetails] = useState(false);

  return (
    <div style={{
      position: 'fixed',
      top: '10px',
      right: '10px',
      background: 'rgba(0, 0, 0, 0.8)',
      color: 'white',
      padding: '10px',
      borderRadius: '4px',
      fontSize: '12px',
      fontFamily: 'monospace',
      zIndex: 10000,
      minWidth: '200px'
    }}>
      <div style={{ 
        display: 'flex', 
        justifyContent: 'space-between', 
        alignItems: 'center',
        marginBottom: '5px'
      }}>
        <span>Overlay Performance</span>
        <span style={{ 
          color: isHealthy ? '#4caf50' : '#f44336',
          fontSize: '10px'
        }}>
          {isHealthy ? '● HEALTHY' : '● DEGRADED'}
        </span>
      </div>
      
      <div>Overlays: {metrics.layerCount}</div>
      <div>HTML: {metrics.htmlOverlayCount}</div>
      <div>3D: {metrics.threeDOverlayCount}</div>
      <div>Avg Update: {metrics.averageUpdateTime.toFixed(2)}ms</div>
      <div>Memory: {metrics.overlayMemoryShare.toFixed(1)}MB</div>
      
      <button
        style={{
          marginTop: '5px',
          padding: '2px 6px',
          fontSize: '10px',
          border: 'none',
          borderRadius: '2px',
          background: '#333',
          color: 'white',
          cursor: 'pointer'
        }}
        onClick={() => setShowDetails(!showDetails)}
      >
        {showDetails ? 'Hide' : 'Show'} Details
      </button>
      
      {showDetails && (
        <pre style={{
          marginTop: '10px',
          fontSize: '10px',
          whiteSpace: 'pre-wrap',
          maxHeight: '300px',
          overflow: 'auto'
        }}>
          {getPerformanceReport()}
        </pre>
      )}
    </div>
  );
};

/**
 * Example navigation component
 */
interface ExampleNavigationProps {
  examples: ExampleSection[];
  activeExample: string;
  onExampleChange: (exampleId: string) => void;
}

const ExampleNavigation: React.FC<ExampleNavigationProps> = ({
  examples,
  activeExample,
  onExampleChange
}) => {
  const categories = ['html', '3d', 'performance', 'integration'] as const;
  
  return (
    <div style={{ 
      borderBottom: '1px solid #ddd', 
      padding: '20px',
      backgroundColor: '#f8f9fa' 
    }}>
      <h2 style={{ margin: '0 0 20px 0' }}>Overlay System Examples</h2>
      <p style={{ margin: '0 0 20px 0', color: '#666' }}>
        Interactive examples demonstrating the overlay system capabilities.
        Performance monitor is shown in the top-right corner.
      </p>
      
      {categories.map(category => {
        const categoryExamples = examples.filter(ex => ex.category === category);
        if (categoryExamples.length === 0) return null;
        
        return (
          <div key={category} style={{ marginBottom: '15px' }}>
            <h4 style={{ 
              margin: '0 0 8px 0', 
              textTransform: 'capitalize',
              color: '#333'
            }}>
              {category} Overlays
            </h4>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {categoryExamples.map(example => (
                <button
                  key={example.id}
                  style={{
                    padding: '8px 12px',
                    border: activeExample === example.id ? '2px solid #007bff' : '1px solid #ddd',
                    borderRadius: '4px',
                    backgroundColor: activeExample === example.id ? '#e3f2fd' : 'white',
                    cursor: 'pointer',
                    fontSize: '14px'
                  }}
                  onClick={() => onExampleChange(example.id)}
                  title={example.description}
                >
                  {example.title}
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
};

/**
 * Main examples application component
 */
export const OverlayExamples: React.FC = () => {
  const [activeExample, setActiveExample] = useState(examples[0].id);
  
  const currentExample = examples.find(ex => ex.id === activeExample);
  
  if (!currentExample) {
    return <div>Example not found</div>;
  }
  
  const ExampleComponent = currentExample.component;
  
  return (
    <OverlayProvider>
      <div style={{ minHeight: '100vh', backgroundColor: '#ffffff' }}>
        <ExampleNavigation
          examples={examples}
          activeExample={activeExample}
          onExampleChange={setActiveExample}
        />
        
        <div style={{ padding: '20px' }}>
          <div style={{
            backgroundColor: '#f8f9fa',
            border: '1px solid #e9ecef',
            borderRadius: '4px',
            padding: '15px',
            marginBottom: '20px'
          }}>
            <h3 style={{ margin: '0 0 8px 0' }}>{currentExample.title}</h3>
            <p style={{ margin: '0', color: '#666' }}>{currentExample.description}</p>
          </div>
          
          <ExampleComponent />
        </div>
        
        {/* Overlay renderer for HTML overlays */}
        <OverlayRenderer />
        
        {/* Performance monitor */}
        <PerformanceMonitor />
      </div>
    </OverlayProvider>
  );
};

/**
 * Standalone example wrapper for testing individual examples
 */
interface StandaloneExampleProps {
  exampleId: string;
  showPerformanceMonitor?: boolean;
}

export const StandaloneExample: React.FC<StandaloneExampleProps> = ({ 
  exampleId, 
  showPerformanceMonitor = true 
}) => {
  const example = examples.find(ex => ex.id === exampleId);
  
  if (!example) {
    return <div>Example "{exampleId}" not found</div>;
  }
  
  const ExampleComponent = example.component;
  
  return (
    <OverlayProvider>
      <div style={{ padding: '20px' }}>
        <ExampleComponent />
        <OverlayRenderer />
        {showPerformanceMonitor && <PerformanceMonitor />}
      </div>
    </OverlayProvider>
  );
};

// Export individual examples for direct usage
export {
  TooltipExample,
  WorldTooltipExample, 
  InteractiveTooltipExample,
  HighlightExample,
  Advanced3DExample,
  PerformanceExample
};

export default OverlayExamples;