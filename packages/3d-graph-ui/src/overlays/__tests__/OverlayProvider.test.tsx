import React from 'react';
import { render, screen, act } from '@testing-library/react';
import { OverlayProvider, useOverlayContext } from '../OverlayProvider';
import { OverlayDefinition } from '../types';

// Test component that uses the overlay context
const TestComponent: React.FC = () => {
  const { addOverlay, removeOverlay, manager } = useOverlayContext();
  
  const handleAddOverlay = () => {
    const definition: OverlayDefinition = {
      type: 'html',
      content: <div data-testid="test-overlay">Test Overlay</div>
    };
    addOverlay(definition);
  };

  return (
    <div>
      <div data-testid="layer-count">{manager.layerCount}</div>
      <button onClick={handleAddOverlay} data-testid="add-overlay">
        Add Overlay
      </button>
    </div>
  );
};

describe('OverlayProvider', () => {
  it('should provide overlay context to children', () => {
    render(
      <OverlayProvider>
        <TestComponent />
      </OverlayProvider>
    );

    expect(screen.getByTestId('layer-count')).toHaveTextContent('0');
    expect(screen.getByTestId('add-overlay')).toBeInTheDocument();
  });

  it('should allow adding overlays through context', () => {
    render(
      <OverlayProvider>
        <TestComponent />
      </OverlayProvider>
    );

    const addButton = screen.getByTestId('add-overlay');
    const layerCount = screen.getByTestId('layer-count');

    expect(layerCount).toHaveTextContent('0');

    act(() => {
      addButton.click();
    });

    expect(layerCount).toHaveTextContent('1');
  });

  it('should throw error when used outside provider', () => {
    // Suppress console.error for this test
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => {
      render(<TestComponent />);
    }).toThrow('useOverlayContext must be used within an OverlayProvider');

    consoleSpy.mockRestore();
  });

  it('should maintain overlay manager instance across re-renders', () => {
    const { rerender } = render(
      <OverlayProvider>
        <TestComponent />
      </OverlayProvider>
    );

    const addButton = screen.getByTestId('add-overlay');
    
    act(() => {
      addButton.click();
    });

    expect(screen.getByTestId('layer-count')).toHaveTextContent('1');

    // Re-render the provider
    rerender(
      <OverlayProvider>
        <TestComponent />
      </OverlayProvider>
    );

    // Layer count should persist
    expect(screen.getByTestId('layer-count')).toHaveTextContent('1');
  });
});

// Test for overlay context methods
const ContextMethodsTestComponent: React.FC = () => {
  const { addOverlay, removeOverlay, updateOverlay, manager } = useOverlayContext();
  const [lastOverlayId, setLastOverlayId] = React.useState<string | null>(null);
  
  const handleAddOverlay = () => {
    const id = addOverlay({
      type: 'html',
      content: <div data-testid="overlay-content">Test Content</div>,
      visible: true
    });
    setLastOverlayId(id);
  };

  const handleRemoveOverlay = () => {
    if (lastOverlayId) {
      removeOverlay(lastOverlayId);
      setLastOverlayId(null);
    }
  };

  const handleUpdateOverlay = () => {
    if (lastOverlayId) {
      updateOverlay(lastOverlayId, { visible: false });
    }
  };

  const layers = manager.getAllLayers();
  const visibleLayers = manager.getVisibleLayers();

  return (
    <div>
      <div data-testid="total-layers">{layers.length}</div>
      <div data-testid="visible-layers">{visibleLayers.length}</div>
      <button onClick={handleAddOverlay} data-testid="add">Add</button>
      <button onClick={handleRemoveOverlay} data-testid="remove">Remove</button>
      <button onClick={handleUpdateOverlay} data-testid="update">Update</button>
    </div>
  );
};

describe('OverlayProvider Context Methods', () => {
  it('should provide working addOverlay method', () => {
    render(
      <OverlayProvider>
        <ContextMethodsTestComponent />
      </OverlayProvider>
    );

    const addButton = screen.getByTestId('add');
    
    act(() => {
      addButton.click();
    });

    expect(screen.getByTestId('total-layers')).toHaveTextContent('1');
    expect(screen.getByTestId('visible-layers')).toHaveTextContent('1');
  });

  it('should provide working removeOverlay method', () => {
    render(
      <OverlayProvider>
        <ContextMethodsTestComponent />
      </OverlayProvider>
    );

    const addButton = screen.getByTestId('add');
    const removeButton = screen.getByTestId('remove');
    
    act(() => {
      addButton.click();
    });

    expect(screen.getByTestId('total-layers')).toHaveTextContent('1');

    act(() => {
      removeButton.click();
    });

    expect(screen.getByTestId('total-layers')).toHaveTextContent('0');
  });

  it('should provide working updateOverlay method', () => {
    render(
      <OverlayProvider>
        <ContextMethodsTestComponent />
      </OverlayProvider>
    );

    const addButton = screen.getByTestId('add');
    const updateButton = screen.getByTestId('update');
    
    act(() => {
      addButton.click();
    });

    expect(screen.getByTestId('visible-layers')).toHaveTextContent('1');

    act(() => {
      updateButton.click();
    });

    expect(screen.getByTestId('total-layers')).toHaveTextContent('1');
    expect(screen.getByTestId('visible-layers')).toHaveTextContent('0');
  });
});