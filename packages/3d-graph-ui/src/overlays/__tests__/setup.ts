import '@testing-library/jest-dom';

// Mock Three.js for testing
jest.mock('three', () => ({
  Mesh: jest.fn(() => ({
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    userData: {},
    add: jest.fn(),
    remove: jest.fn(),
    dispose: jest.fn()
  })),
  Vector3: jest.fn((x = 0, y = 0, z = 0) => ({
    x, y, z,
    set: jest.fn(),
    copy: jest.fn(),
    add: jest.fn(),
    sub: jest.fn(),
    multiply: jest.fn(),
    normalize: jest.fn(),
    length: jest.fn(() => Math.sqrt(x * x + y * y + z * z)),
    distanceTo: jest.fn(),
    clone: jest.fn()
  })),
  Object3D: jest.fn(() => ({
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    userData: {},
    add: jest.fn(),
    remove: jest.fn(),
    dispose: jest.fn(),
    traverse: jest.fn()
  })),
  Scene: jest.fn(() => ({
    add: jest.fn(),
    remove: jest.fn(),
    children: []
  })),
  Camera: jest.fn(() => ({
    position: { x: 0, y: 0, z: 0 },
    getWorldPosition: jest.fn(),
    getWorldDirection: jest.fn(),
    updateMatrixWorld: jest.fn(),
    matrixWorldInverse: {
      elements: new Array(16).fill(0)
    },
    projectionMatrix: {
      elements: new Array(16).fill(0)
    }
  })),
  WebGLRenderer: jest.fn(() => ({
    domElement: document.createElement('canvas'),
    getSize: jest.fn(() => ({ width: 800, height: 600 })),
    setSize: jest.fn(),
    render: jest.fn(),
    dispose: jest.fn()
  }))
}));

// Mock React Three Fiber
jest.mock('@react-three/fiber', () => ({
  useThree: jest.fn(() => ({
    camera: {
      position: { x: 0, y: 0, z: 0 },
      getWorldPosition: jest.fn(),
      getWorldDirection: jest.fn(),
      updateMatrixWorld: jest.fn(),
      matrixWorldInverse: {
        elements: new Array(16).fill(0)
      },
      projectionMatrix: {
        elements: new Array(16).fill(0)
      }
    },
    scene: {
      add: jest.fn(),
      remove: jest.fn(),
      children: []
    },
    gl: {
      domElement: document.createElement('canvas'),
      getSize: jest.fn(() => ({ width: 800, height: 600 }))
    },
    size: { width: 800, height: 600 },
    viewport: { width: 800, height: 600 }
  })),
  useFrame: jest.fn(),
  Canvas: jest.fn(({ children }) => {
    const React = require('react');
    return React.createElement('div', { 'data-testid': 'canvas' }, children);
  })
}));

// Mock performance.now for consistent testing
Object.defineProperty(window, 'performance', {
  value: {
    now: jest.fn(() => Date.now())
  }
});

// Mock requestAnimationFrame
global.requestAnimationFrame = jest.fn((cb) => {
  setTimeout(cb, 16); // 16ms = ~60fps
  return 1;
});

global.cancelAnimationFrame = jest.fn();

// Mock DOM methods that might not be available in test environment
Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', {
  value: jest.fn(() => ({
    top: 0,
    left: 0,
    bottom: 600,
    right: 800,
    width: 800,
    height: 600,
    x: 0,
    y: 0
  }))
});

// Mock ResizeObserver
global.ResizeObserver = jest.fn().mockImplementation(() => ({
  observe: jest.fn(),
  unobserve: jest.fn(),
  disconnect: jest.fn()
}));

// Suppress console warnings in tests unless explicitly testing them
const originalError = console.error;
beforeEach(() => {
  console.error = (...args: any[]) => {
    if (
      typeof args[0] === 'string' &&
      args[0].includes('Warning: ReactDOM.render is deprecated')
    ) {
      return;
    }
    originalError.call(console, ...args);
  };
});

afterEach(() => {
  console.error = originalError;
});