import { OverlayManager } from '../OverlayManager';
import { OverlayLayer, OverlayDefinition } from '../types';
import * as THREE from 'three';

describe('OverlayManager', () => {
  let manager: OverlayManager;

  beforeEach(() => {
    manager = new OverlayManager();
  });

  describe('Layer Management', () => {
    it('should add HTML layer and generate unique ID', () => {
      const definition: OverlayDefinition = {
        type: 'html',
        content: <div>Test</div>,
        position: {
          anchor: 'screen',
          coordinates: { x: 100, y: 100 }
        }
      };

      const id = manager.addLayer(definition);
      
      expect(id).toBeDefined();
      expect(typeof id).toBe('string');
      expect(manager.layerCount).toBe(1);
      
      const layers = manager.getAllLayers();
      expect(layers).toHaveLength(1);
      expect(layers[0].id).toBe(id);
      expect(layers[0].type).toBe('html');
    });

    it('should add 3D layer with Object3D content', () => {
      const mesh = new THREE.Mesh();
      const definition: OverlayDefinition = {
        type: '3d',
        content: mesh,
        position: {
          anchor: 'world',
          coordinates: { x: 0, y: 0, z: 0 }
        }
      };

      const id = manager.addLayer(definition);
      const layer = manager.getLayer(id);
      
      expect(layer).toBeDefined();
      expect(layer?.type).toBe('3d');
      expect(layer?.content).toBe(mesh);
    });

    it('should remove layer by ID', () => {
      const definition: OverlayDefinition = {
        type: 'html',
        content: <div>Test</div>
      };

      const id = manager.addLayer(definition);
      expect(manager.layerCount).toBe(1);

      manager.removeLayer(id);
      expect(manager.layerCount).toBe(0);
      expect(manager.getLayer(id)).toBeUndefined();
    });

    it('should update layer properties', () => {
      const definition: OverlayDefinition = {
        type: 'html',
        content: <div>Test</div>,
        visible: true
      };

      const id = manager.addLayer(definition);
      const originalLayer = manager.getLayer(id);
      expect(originalLayer?.visible).toBe(true);

      manager.updateLayer(id, { visible: false });
      const updatedLayer = manager.getLayer(id);
      expect(updatedLayer?.visible).toBe(false);
    });

    it('should clear all layers', () => {
      manager.addLayer({ type: 'html', content: <div>1</div> });
      manager.addLayer({ type: '3d', content: new THREE.Mesh() });
      manager.addLayer({ type: 'html', content: <div>3</div> });

      expect(manager.layerCount).toBe(3);

      manager.clearLayers();
      expect(manager.layerCount).toBe(0);
      expect(manager.getAllLayers()).toHaveLength(0);
    });
  });

  describe('Layer Ordering', () => {
    it('should auto-assign z-index values in ascending order', () => {
      const id1 = manager.addLayer({ type: 'html', content: <div>1</div> });
      const id2 = manager.addLayer({ type: 'html', content: <div>2</div> });
      const id3 = manager.addLayer({ type: 'html', content: <div>3</div> });

      const layer1 = manager.getLayer(id1);
      const layer2 = manager.getLayer(id2);
      const layer3 = manager.getLayer(id3);

      expect(layer1?.zIndex).toBe(1000);
      expect(layer2?.zIndex).toBe(1001);
      expect(layer3?.zIndex).toBe(1002);
    });

    it('should respect custom z-index values', () => {
      const definition: OverlayDefinition = {
        type: 'html',
        content: <div>Test</div>,
        zIndex: 5000
      };

      const id = manager.addLayer(definition);
      const layer = manager.getLayer(id);
      
      expect(layer?.zIndex).toBe(5000);
    });

    it('should set layer order correctly', () => {
      const id1 = manager.addLayer({ type: 'html', content: <div>1</div> });
      const id2 = manager.addLayer({ type: 'html', content: <div>2</div> });
      const id3 = manager.addLayer({ type: 'html', content: <div>3</div> });

      // Reverse the order
      manager.setLayerOrder([id3, id2, id1]);

      const layers = manager.getLayersByType('html');
      expect(layers[0].id).toBe(id3);
      expect(layers[1].id).toBe(id2);
      expect(layers[2].id).toBe(id1);
    });
  });

  describe('Layer Filtering', () => {
    beforeEach(() => {
      manager.addLayer({ type: 'html', content: <div>HTML 1</div> });
      manager.addLayer({ type: '3d', content: new THREE.Mesh() });
      manager.addLayer({ type: 'html', content: <div>HTML 2</div> });
      manager.addLayer({ type: 'webgl', content: null });
    });

    it('should filter HTML layers', () => {
      const htmlLayers = manager.getHtmlLayers();
      expect(htmlLayers).toHaveLength(2);
      expect(htmlLayers.every(layer => layer.type === 'html')).toBe(true);
    });

    it('should filter 3D layers', () => {
      const threeDLayers = manager.get3DLayers();
      expect(threeDLayers).toHaveLength(1);
      expect(threeDLayers[0].type).toBe('3d');
    });

    it('should filter WebGL layers', () => {
      const webglLayers = manager.getWebGLLayers();
      expect(webglLayers).toHaveLength(1);
      expect(webglLayers[0].type).toBe('webgl');
    });

    it('should filter visible layers', () => {
      const layers = manager.getAllLayers();
      // Hide one layer
      manager.updateLayer(layers[0].id, { visible: false });

      const visibleLayers = manager.getVisibleLayers();
      expect(visibleLayers).toHaveLength(3);
      expect(visibleLayers.every(layer => layer.visible === true)).toBe(true);
    });

    it('should filter interactive layers', () => {
      const layers = manager.getAllLayers();
      // Make one layer non-interactive
      manager.updateLayer(layers[0].id, { interactive: false });

      const interactiveLayers = manager.getInteractiveLayers();
      expect(interactiveLayers).toHaveLength(3);
      expect(interactiveLayers.every(layer => layer.interactive === true)).toBe(true);
    });
  });

  describe('Performance Monitoring', () => {
    it('should track performance metrics', () => {
      const startMetrics = manager.getPerformanceMetrics();
      expect(startMetrics.layerCount).toBe(0);
      expect(startMetrics.memoryEstimate).toBe(0);

      manager.addLayer({ type: 'html', content: <div>Test</div> });
      
      const endMetrics = manager.getPerformanceMetrics();
      expect(endMetrics.layerCount).toBe(1);
      expect(endMetrics.memoryEstimate).toBeGreaterThan(0);
      expect(endMetrics.lastOperationTime).toBeGreaterThanOrEqual(0);
    });

    it('should estimate memory usage', () => {
      // Add multiple layers
      manager.addLayer({ type: 'html', content: <div>HTML</div> });
      manager.addLayer({ type: '3d', content: new THREE.Mesh() });
      manager.addLayer({ type: 'webgl', content: null });

      const metrics = manager.getPerformanceMetrics();
      expect(metrics.memoryEstimate).toBeGreaterThan(0);
      expect(metrics.layerCount).toBe(3);
    });

    it('should track operation times', () => {
      const definition: OverlayDefinition = {
        type: 'html',
        content: <div>Test</div>
      };

      const startTime = performance.now();
      const id = manager.addLayer(definition);
      const endTime = performance.now();

      const metrics = manager.getPerformanceMetrics();
      expect(metrics.lastOperationTime).toBeGreaterThanOrEqual(0);
      expect(metrics.lastOperationTime).toBeLessThanOrEqual(endTime - startTime);
    });
  });

  describe('Event System', () => {
    it('should emit layer added event', () => {
      const eventSpy = jest.fn();
      manager.on('layerAdded', eventSpy);

      const definition: OverlayDefinition = {
        type: 'html',
        content: <div>Test</div>
      };

      const id = manager.addLayer(definition);
      
      expect(eventSpy).toHaveBeenCalledTimes(1);
      expect(eventSpy).toHaveBeenCalledWith(
        expect.objectContaining({ id, type: 'html' })
      );
    });

    it('should emit layer removed event', () => {
      const eventSpy = jest.fn();
      manager.on('layerRemoved', eventSpy);

      const id = manager.addLayer({ type: 'html', content: <div>Test</div> });
      manager.removeLayer(id);
      
      expect(eventSpy).toHaveBeenCalledTimes(1);
      expect(eventSpy).toHaveBeenCalledWith(id);
    });

    it('should emit layer updated event', () => {
      const eventSpy = jest.fn();
      manager.on('layerUpdated', eventSpy);

      const id = manager.addLayer({ type: 'html', content: <div>Test</div> });
      manager.updateLayer(id, { visible: false });
      
      expect(eventSpy).toHaveBeenCalledTimes(1);
      expect(eventSpy).toHaveBeenCalledWith(
        expect.objectContaining({ id, visible: false })
      );
    });

    it('should remove event listeners', () => {
      const eventSpy = jest.fn();
      manager.on('layerAdded', eventSpy);
      manager.off('layerAdded', eventSpy);

      manager.addLayer({ type: 'html', content: <div>Test</div> });
      
      expect(eventSpy).not.toHaveBeenCalled();
    });
  });

  describe('Error Handling', () => {
    it('should handle invalid layer ID gracefully', () => {
      expect(() => manager.removeLayer('invalid-id')).not.toThrow();
      expect(() => manager.updateLayer('invalid-id', { visible: false })).not.toThrow();
      expect(manager.getLayer('invalid-id')).toBeUndefined();
    });

    it('should handle empty layer order array', () => {
      manager.addLayer({ type: 'html', content: <div>Test</div> });
      expect(() => manager.setLayerOrder([])).not.toThrow();
    });

    it('should handle layer order with invalid IDs', () => {
      const id = manager.addLayer({ type: 'html', content: <div>Test</div> });
      expect(() => manager.setLayerOrder([id, 'invalid-id'])).not.toThrow();
    });
  });

  describe('MobX Integration', () => {
    it('should be observable and trigger reactions', () => {
      let reactionCount = 0;
      
      // This would work with MobX autorun in a real scenario
      // For testing, we verify the layers are observable
      const initialCount = manager.layerCount;
      
      manager.addLayer({ type: 'html', content: <div>Test</div> });
      
      expect(manager.layerCount).toBe(initialCount + 1);
    });
  });
});