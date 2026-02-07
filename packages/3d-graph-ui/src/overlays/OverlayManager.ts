import { 
  OverlayLayer, 
  OverlayLayerType, 
  IOverlayManager,
  OverlayPerformanceMetrics,
  OverlayEvents
} from './types';

/**
 * Core overlay manager implementation using plain JavaScript.
 * Handles lifecycle operations for overlay layers with performance monitoring.
 */
export class OverlayManager implements IOverlayManager {
  private _layers = new Map<string, OverlayLayer>();
  private _nextZIndex = 1000; // Start above typical UI z-index values
  private _performanceMetrics: OverlayPerformanceMetrics;
  private _eventHandlers: Partial<OverlayEvents> = {};
  private _changeListeners: Set<() => void> = new Set();

  constructor() {
    this._performanceMetrics = {
      layerCount: 0,
      lastOperationTime: 0,
      memoryUsage: 0,
      renderImpact: 0
    };
  }

  /**
   * Add a change listener for manual reactivity
   */
  addChangeListener(listener: () => void) {
    this._changeListeners.add(listener);
  }

  /**
   * Remove a change listener
   */
  removeChangeListener(listener: () => void) {
    this._changeListeners.delete(listener);
  }

  /**
   * Notify all change listeners
   */
  private notifyChange() {
    this._changeListeners.forEach(listener => listener());
  }

  /**
   * Get all managed overlay layers (read-only)
   */
  get layers(): Map<string, OverlayLayer> {
    return new Map(this._layers);
  }

  /**
   * Get current performance metrics
   */
  get performanceMetrics(): OverlayPerformanceMetrics {
    return { ...this._performanceMetrics };
  }

  /**
   * Add a new overlay layer
   * @param layer - Complete overlay layer definition
   * @returns Generated layer ID
   */
  addLayer = (layer: OverlayLayer): string => {
    const startTime = performance.now();
    
    // Generate unique ID if not provided or if ID already exists
    let layerId = layer.id;
    if (!layerId || this._layers.has(layerId)) {
      layerId = this._generateLayerId();
    }

    // Ensure z-index is set and unique
    const zIndex = layer.zIndex || this._getNextZIndex();
    
    const completeLayer: OverlayLayer = {
      ...layer,
      id: layerId,
      zIndex,
      visible: layer.visible ?? true,
      interactive: layer.interactive ?? true
    };

    this._layers.set(layerId, completeLayer);
    this._updatePerformanceMetrics(startTime);
    this._emitEvent('layerAdded', completeLayer);
    
    this.notifyChange();

    return layerId;
  };

  /**
   * Remove an overlay layer
   * @param id - Layer ID to remove
   */
  removeLayer = (id: string): void => {
    const startTime = performance.now();
    
    if (this._layers.has(id)) {
      this._layers.delete(id);
      this._updatePerformanceMetrics(startTime);
      this._emitEvent('layerRemoved', id);
      this.notifyChange();
    }
  };

  /**
   * Update an existing overlay layer
   * @param id - Layer ID to update
   * @param updates - Partial layer updates
   */
  updateLayer = (id: string, updates: Partial<OverlayLayer>): void => {
    const startTime = performance.now();
    
    const existingLayer = this._layers.get(id);
    if (existingLayer) {
      const updatedLayer: OverlayLayer = {
        ...existingLayer,
        ...updates,
        id // Prevent ID changes
      };
      
      this._layers.set(id, updatedLayer);
      this._updatePerformanceMetrics(startTime);
      this._emitEvent('layerUpdated', id, updates);
      this.notifyChange();
    }
  };

  /**
   * Set layer ordering by layer IDs
   * @param layerIds - Array of layer IDs in desired order (first = lowest z-index)
   */
  setLayerOrder = (layerIds: string[]): void => {
    const startTime = performance.now();
    
    layerIds.forEach((id, index) => {
      const layer = this._layers.get(id);
      if (layer) {
        const newZIndex = 1000 + index; // Start from base z-index
        this.updateLayer(id, { zIndex: newZIndex });
      }
    });
    
    this._updatePerformanceMetrics(startTime);
  };

  /**
   * Get layers filtered by type
   * @param type - Layer type to filter by
   * @returns Array of layers matching the type
   */
  getLayersByType = (type: OverlayLayerType): OverlayLayer[] => {
    return Array.from(this._layers.values()).filter(layer => layer.type === type);
  };

  /**
   * Get layers sorted by z-index (lowest to highest)
   * @returns Array of layers sorted by z-index
   */
  getLayersByZIndex = (): OverlayLayer[] => {
    return Array.from(this._layers.values()).sort((a, b) => a.zIndex - b.zIndex);
  };

  /**
   * Clear all layers
   */
  clearLayers = (): void => {
    const startTime = performance.now();
    
    const layerIds = Array.from(this._layers.keys());
    this._layers.clear();
    this._nextZIndex = 1000;
    
    this._updatePerformanceMetrics(startTime);
    
    // Emit remove events for all layers
    layerIds.forEach(id => this._emitEvent('layerRemoved', id));
    this.notifyChange();
  };

  /**
   * Get layer by ID
   * @param id - Layer ID
   * @returns Layer if found, undefined otherwise
   */
  getLayer = (id: string): OverlayLayer | undefined => {
    return this._layers.get(id);
  };

  /**
   * Register event handler
   * @param event - Event type
   * @param handler - Event handler function
   */
  on = <K extends keyof OverlayEvents>(event: K, handler: OverlayEvents[K]): void => {
    this._eventHandlers[event] = handler;
  };

  /**
   * Unregister event handler
   * @param event - Event type
   */
  off = <K extends keyof OverlayEvents>(event: K): void => {
    delete this._eventHandlers[event];
  };

  /**
   * Get HTML layers sorted by z-index for rendering
   */
  getHtmlLayers = (): OverlayLayer[] => {
    const htmlLayers = this.getLayersByType('html');
    const visibleHtmlLayers = htmlLayers.filter(layer => layer.visible);
    return visibleHtmlLayers.sort((a, b) => a.zIndex - b.zIndex);
  };

  /**
   * Get 3D layers sorted by z-index for rendering
   */
  get3DLayers = (): OverlayLayer[] => {
    return this.getLayersByType('3d')
      .filter(layer => layer.visible)
      .sort((a, b) => a.zIndex - b.zIndex);
  };

  /**
   * Get WebGL layers sorted by z-index for rendering
   */
  getWebGLLayers = (): OverlayLayer[] => {
    return this.getLayersByType('webgl')
      .filter(layer => layer.visible)
      .sort((a, b) => a.zIndex - b.zIndex);
  };

  /**
   * Get all visible layers sorted by z-index
   */
  getVisibleLayers = (): OverlayLayer[] => {
    return Array.from(this._layers.values())
      .filter(layer => layer.visible)
      .sort((a, b) => a.zIndex - b.zIndex);
  };

  /**
   * Get all interactive layers sorted by z-index
   */
  getInteractiveLayers = (): OverlayLayer[] => {
    return Array.from(this._layers.values())
      .filter(layer => layer.interactive)
      .sort((a, b) => a.zIndex - b.zIndex);
  };

  /**
   * Get current performance metrics
   */
  getPerformanceMetrics = (): OverlayPerformanceMetrics => {
    return { ...this._performanceMetrics };
  };


  // Private helper methods

  private _generateLayerId = (): string => {
    return `overlay-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  };

  private _getNextZIndex = (): number => {
    return this._nextZIndex++;
  };

  private _updatePerformanceMetrics = (startTime: number): void => {
    const operationTime = performance.now() - startTime;
    
    this._performanceMetrics = {
      layerCount: this._layers.size,
      lastOperationTime: operationTime,
      memoryUsage: this._estimateMemoryUsage(),
      renderImpact: this._estimateRenderImpact()
    };

    this._emitEvent('metricsUpdated', this._performanceMetrics);
  };

  private _estimateMemoryUsage = (): number => {
    // Rough estimation of memory usage in bytes
    // Each layer object + content references
    const baseLayerSize = 200; // Estimated bytes per layer object
    const contentMultiplier = 1000; // Estimated bytes per content reference
    
    return this._layers.size * (baseLayerSize + contentMultiplier);
  };

  private _estimateRenderImpact = (): number => {
    // Estimate render time impact based on layer count and types
    const htmlLayers = this.getLayersByType('html').length;
    const threeDLayers = this.getLayersByType('3d').length;
    const webglLayers = this.getLayersByType('webgl').length;
    
    // Rough estimates in milliseconds
    return (htmlLayers * 0.1) + (threeDLayers * 0.5) + (webglLayers * 1.0);
  };

  private _emitEvent = <K extends keyof OverlayEvents>(
    event: K, 
    ...args: Parameters<OverlayEvents[K]>
  ): void => {
    const handler = this._eventHandlers[event];
    if (handler) {
      // @ts-ignore - TypeScript has trouble with the spread args
      handler(...args);
    }
  };
}