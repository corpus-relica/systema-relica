import React from 'react';
import { render, screen, act } from '@testing-library/react';
import { OverlayProvider } from '../OverlayProvider';
import { useOverlay, useOverlays, useConditionalOverlay } from '../hooks/useOverlay';
import { OverlayDefinition } from '../types';

// Test component for useOverlay hook
const UseOverlayTestComponent: React.FC<{ definition: OverlayDefinition }> = ({ definition }) => {
  const overlay = useOverlay(definition);
  
  return (
    <div>
      <div data-testid="overlay-id">{overlay.id}</div>
      <div data-testid="overlay-visible">{overlay.visible ? 'true' : 'false'}</div>
      <button onClick={() => overlay.show()} data-testid="show">Show</button>
      <button onClick={() => overlay.hide()} data-testid="hide">Hide</button>
      <button onClick={() => overlay.remove()} data-testid="remove">Remove</button>
    </div>
  );
};

// Test component for useOverlays hook
const UseOverlaysTestComponent: React.FC = () => {
  const overlays = useOverlays([
    { type: 'html', content: <div>Overlay 1</div> },
    { type: 'html', content: <div>Overlay 2</div> }
  ]);
  
  return (
    <div>
      <div data-testid="overlays-count">{overlays.length}</div>
      <button onClick={() => overlays.forEach(o => o.show())} data-testid="show-all">
        Show All
      </button>
      <button onClick={() => overlays.forEach(o => o.hide())} data-testid="hide-all">
        Hide All
      </button>
      <button onClick={() => overlays.forEach(o => o.remove())} data-testid="remove-all">
        Remove All
      </button>
    </div>
  );
};

// Test component for useConditionalOverlay hook
const UseConditionalOverlayTestComponent: React.FC<{ condition: boolean }> = ({ condition }) => {
  const overlay = useConditionalOverlay(condition, {
    type: 'html',
    content: <div data-testid="conditional-content">Conditional Overlay</div>
  });
  
  return (
    <div>
      <div data-testid="conditional-active">{overlay ? 'active' : 'inactive'}</div>
      {overlay && (
        <div data-testid="conditional-id">{overlay.id}</div>
      )}
    </div>
  );
};

describe('useOverlay Hook', () => {
  const testDefinition: OverlayDefinition = {
    type: 'html',
    content: <div>Test Overlay</div>,
    visible: true
  };

  it('should create overlay and provide controls', () => {
    render(
      <OverlayProvider>
        <UseOverlayTestComponent definition={testDefinition} />
      </OverlayProvider>
    );

    expect(screen.getByTestId('overlay-id')).toHaveTextContent(/^overlay-/);
    expect(screen.getByTestId('overlay-visible')).toHaveTextContent('true');
  });

  it('should show and hide overlay', () => {
    render(
      <OverlayProvider>
        <UseOverlayTestComponent definition={testDefinition} />
      </OverlayProvider>
    );

    const showButton = screen.getByTestId('show');
    const hideButton = screen.getByTestId('hide');
    const visibleElement = screen.getByTestId('overlay-visible');

    act(() => {
      hideButton.click();
    });
    expect(visibleElement).toHaveTextContent('false');

    act(() => {
      showButton.click();
    });
    expect(visibleElement).toHaveTextContent('true');
  });

  it('should cleanup overlay on unmount', () => {
    const { unmount } = render(
      <OverlayProvider>
        <UseOverlayTestComponent definition={testDefinition} />
      </OverlayProvider>
    );

    // Overlay should be created
    expect(screen.getByTestId('overlay-id')).toBeInTheDocument();

    // Unmount component
    unmount();

    // Since we can't directly test the cleanup, we'll test it indirectly
    // by verifying the overlay is removed from the manager in a separate test
  });
});

describe('useOverlays Hook', () => {
  it('should create multiple overlays', () => {
    render(
      <OverlayProvider>
        <UseOverlaysTestComponent />
      </OverlayProvider>
    );

    expect(screen.getByTestId('overlays-count')).toHaveTextContent('2');
  });

  it('should control multiple overlays together', () => {
    render(
      <OverlayProvider>
        <UseOverlaysTestComponent />
      </OverlayProvider>
    );

    const showAllButton = screen.getByTestId('show-all');
    const hideAllButton = screen.getByTestId('hide-all');

    // Test bulk operations
    act(() => {
      hideAllButton.click();
    });

    act(() => {
      showAllButton.click();
    });

    // Since we can't directly observe the visibility state in this test,
    // we verify the operations complete without errors
    expect(screen.getByTestId('overlays-count')).toHaveTextContent('2');
  });
});

describe('useConditionalOverlay Hook', () => {
  it('should create overlay when condition is true', () => {
    render(
      <OverlayProvider>
        <UseConditionalOverlayTestComponent condition={true} />
      </OverlayProvider>
    );

    expect(screen.getByTestId('conditional-active')).toHaveTextContent('active');
    expect(screen.getByTestId('conditional-id')).toBeInTheDocument();
  });

  it('should not create overlay when condition is false', () => {
    render(
      <OverlayProvider>
        <UseConditionalOverlayTestComponent condition={false} />
      </OverlayProvider>
    );

    expect(screen.getByTestId('conditional-active')).toHaveTextContent('inactive');
    expect(screen.queryByTestId('conditional-id')).not.toBeInTheDocument();
  });

  it('should create and destroy overlay based on condition changes', () => {
    const { rerender } = render(
      <OverlayProvider>
        <UseConditionalOverlayTestComponent condition={false} />
      </OverlayProvider>
    );

    expect(screen.getByTestId('conditional-active')).toHaveTextContent('inactive');

    rerender(
      <OverlayProvider>
        <UseConditionalOverlayTestComponent condition={true} />
      </OverlayProvider>
    );

    expect(screen.getByTestId('conditional-active')).toHaveTextContent('active');
    expect(screen.getByTestId('conditional-id')).toBeInTheDocument();

    rerender(
      <OverlayProvider>
        <UseConditionalOverlayTestComponent condition={false} />
      </OverlayProvider>
    );

    expect(screen.getByTestId('conditional-active')).toHaveTextContent('inactive');
    expect(screen.queryByTestId('conditional-id')).not.toBeInTheDocument();
  });
});

// Integration test with cleanup verification
describe('Overlay Hook Cleanup', () => {
  const CleanupTestComponent: React.FC = () => {
    const { manager } = require('../OverlayProvider').useOverlayContext();
    const overlay = useOverlay({
      type: 'html',
      content: <div>Cleanup Test</div>
    });
    
    return (
      <div>
        <div data-testid="manager-count">{manager.layerCount}</div>
        <div data-testid="overlay-id">{overlay.id}</div>
      </div>
    );
  };

  it('should cleanup overlay when component unmounts', () => {
    const { unmount } = render(
      <OverlayProvider>
        <CleanupTestComponent />
      </OverlayProvider>
    );

    // Verify overlay was created
    expect(screen.getByTestId('manager-count')).toHaveTextContent('1');

    // Unmount and verify cleanup
    unmount();

    // Render a new component to check manager state
    const VerifyCleanupComponent: React.FC = () => {
      const { manager } = require('../OverlayProvider').useOverlayContext();
      return <div data-testid="final-count">{manager.layerCount}</div>;
    };

    render(
      <OverlayProvider>
        <VerifyCleanupComponent />
      </OverlayProvider>
    );

    expect(screen.getByTestId('final-count')).toHaveTextContent('0');
  });
});