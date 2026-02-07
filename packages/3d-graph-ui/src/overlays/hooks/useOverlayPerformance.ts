import { useState, useEffect, useRef, useCallback } from 'react';
import { useFrame } from '@react-three/fiber';
import { useOverlayContext } from '../OverlayProvider';
import { OverlayPerformanceMetrics } from '../types';

/**
 * Extended performance metrics that include overlay-specific data
 */
export interface OverlayPerformanceData extends OverlayPerformanceMetrics {
  /** HTML overlay count */
  htmlOverlayCount: number;
  /** 3D overlay count */
  threeDOverlayCount: number;
  /** WebGL overlay count */
  webglOverlayCount: number;
  /** Average overlay update time (ms) */
  averageUpdateTime: number;
  /** Peak overlay count during session */
  peakOverlayCount: number;
  /** Total overlay operations performed */
  totalOperations: number;
  /** Memory usage attribution to overlays (estimated) */
  overlayMemoryShare: number;
}

/**
 * Performance monitoring options for overlay system
 */
export interface OverlayPerformanceOptions {
  /** Enable real-time monitoring (default: true) */
  enabled?: boolean;
  /** Update interval for metrics in milliseconds (default: 1000) */
  updateInterval?: number;
  /** Maximum operation time samples to keep (default: 100) */
  maxSamples?: number;
  /** Callback for performance warnings */
  onPerformanceWarning?: (metrics: OverlayPerformanceData, warning: string) => void;
  /** Enable detailed timing measurements (may impact performance) */
  enableDetailedTiming?: boolean;
}

/**
 * Performance thresholds for overlay system
 */
const OVERLAY_PERFORMANCE_THRESHOLDS = {
  MAX_OVERLAY_COUNT: 50,
  MAX_OPERATION_TIME: 5.0, // milliseconds
  MAX_UPDATE_TIME: 2.0, // milliseconds
  MAX_MEMORY_SHARE: 50, // MB
  MAX_RENDER_IMPACT: 8.0, // milliseconds
} as const;

/**
 * Hook for monitoring overlay system performance
 * Integrates with the existing performance monitoring system
 */
export const useOverlayPerformance = (
  options: OverlayPerformanceOptions = {}
): {
  metrics: OverlayPerformanceData;
  isHealthy: boolean;
  resetMetrics: () => void;
  recordOperation: (operationType: string, duration: number) => void;
  getPerformanceReport: () => string;
} => {
  const {
    enabled = true,
    updateInterval = 1000,
    maxSamples = 100,
    onPerformanceWarning,
    enableDetailedTiming = false
  } = options;

  const { manager } = useOverlayContext();
  
  const [metrics, setMetrics] = useState<OverlayPerformanceData>({
    layerCount: 0,
    lastOperationTime: 0,
    memoryUsage: 0,
    renderImpact: 0,
    htmlOverlayCount: 0,
    threeDOverlayCount: 0,
    webglOverlayCount: 0,
    averageUpdateTime: 0,
    peakOverlayCount: 0,
    totalOperations: 0,
    overlayMemoryShare: 0
  });

  // Internal tracking
  const operationTimesRef = useRef<number[]>([]);
  const peakCountRef = useRef(0);
  const totalOperationsRef = useRef(0);
  const lastFrameTimeRef = useRef(performance.now());
  const baselineMemoryRef = useRef<number>(0);

  /**
   * Record an overlay operation and its performance impact
   */
  const recordOperation = useCallback((operationType: string, duration: number) => {
    if (!enabled) return;

    operationTimesRef.current.push(duration);
    if (operationTimesRef.current.length > maxSamples) {
      operationTimesRef.current.shift();
    }

    totalOperationsRef.current++;

    // Check for performance warnings
    if (onPerformanceWarning && duration > OVERLAY_PERFORMANCE_THRESHOLDS.MAX_OPERATION_TIME) {
      onPerformanceWarning(
        metrics,
        `Slow ${operationType} operation: ${duration.toFixed(2)}ms`
      );
    }
  }, [enabled, maxSamples, metrics, onPerformanceWarning]);

  /**
   * Update overlay counts and performance metrics
   */
  const updateMetrics = useCallback(() => {
    if (!enabled) return;

    const htmlLayers = manager.getLayersByType('html');
    const threeDLayers = manager.getLayersByType('3d');
    const webglLayers = manager.getLayersByType('webgl');
    const totalLayers = htmlLayers.length + threeDLayers.length + webglLayers.length;

    // Update peak count
    if (totalLayers > peakCountRef.current) {
      peakCountRef.current = totalLayers;
    }

    // Calculate average operation time
    const averageUpdateTime = operationTimesRef.current.length > 0
      ? operationTimesRef.current.reduce((sum, time) => sum + time, 0) / operationTimesRef.current.length
      : 0;

    // Estimate memory usage (rough calculation)
    const estimatedMemoryPerLayer = 0.5; // MB per layer estimate
    const overlayMemoryShare = totalLayers * estimatedMemoryPerLayer;

    // Estimate render impact
    const renderImpact = (htmlLayers.length * 0.1) + (threeDLayers.length * 0.5) + (webglLayers.length * 1.0);

    const newMetrics: OverlayPerformanceData = {
      layerCount: totalLayers,
      lastOperationTime: operationTimesRef.current[operationTimesRef.current.length - 1] || 0,
      memoryUsage: overlayMemoryShare,
      renderImpact,
      htmlOverlayCount: htmlLayers.length,
      threeDOverlayCount: threeDLayers.length,
      webglOverlayCount: webglLayers.length,
      averageUpdateTime,
      peakOverlayCount: peakCountRef.current,
      totalOperations: totalOperationsRef.current,
      overlayMemoryShare
    };

    setMetrics(newMetrics);

    // Performance warnings
    if (onPerformanceWarning) {
      if (totalLayers > OVERLAY_PERFORMANCE_THRESHOLDS.MAX_OVERLAY_COUNT) {
        onPerformanceWarning(newMetrics, `High overlay count: ${totalLayers}`);
      }
      if (averageUpdateTime > OVERLAY_PERFORMANCE_THRESHOLDS.MAX_UPDATE_TIME) {
        onPerformanceWarning(newMetrics, `Slow average update time: ${averageUpdateTime.toFixed(2)}ms`);
      }
      if (renderImpact > OVERLAY_PERFORMANCE_THRESHOLDS.MAX_RENDER_IMPACT) {
        onPerformanceWarning(newMetrics, `High render impact: ${renderImpact.toFixed(2)}ms`);
      }
      if (overlayMemoryShare > OVERLAY_PERFORMANCE_THRESHOLDS.MAX_MEMORY_SHARE) {
        onPerformanceWarning(newMetrics, `High memory usage: ${overlayMemoryShare.toFixed(2)}MB`);
      }
    }
  }, [enabled, manager, onPerformanceWarning]);

  /**
   * Monitor overlay manager operations
   */
  useEffect(() => {
    if (!enabled) return;

    const handleLayerAdded = () => {
      const startTime = performance.now();
      // Measure the operation time on next tick
      setTimeout(() => {
        const duration = performance.now() - startTime;
        recordOperation('add', duration);
      }, 0);
    };

    const handleLayerRemoved = () => {
      const startTime = performance.now();
      setTimeout(() => {
        const duration = performance.now() - startTime;
        recordOperation('remove', duration);
      }, 0);
    };

    const handleLayerUpdated = () => {
      const startTime = performance.now();
      setTimeout(() => {
        const duration = performance.now() - startTime;
        recordOperation('update', duration);
      }, 0);
    };

    // Register event listeners if manager supports events
    if (typeof manager.on === 'function') {
      manager.on('layerAdded', handleLayerAdded);
      manager.on('layerRemoved', handleLayerRemoved);
      manager.on('layerUpdated', handleLayerUpdated);

      return () => {
        if (typeof manager.off === 'function') {
          manager.off('layerAdded', handleLayerAdded);
          manager.off('layerRemoved', handleLayerRemoved);
          manager.off('layerUpdated', handleLayerUpdated);
        }
      };
    }
  }, [enabled, manager, recordOperation]);

  /**
   * Periodic metrics update
   */
  useEffect(() => {
    if (!enabled) return;

    updateMetrics(); // Initial update

    const interval = setInterval(updateMetrics, updateInterval);
    return () => clearInterval(interval);
  }, [enabled, updateInterval, updateMetrics]);

  /**
   * Frame-based monitoring (optional detailed timing)
   */
  useFrame(() => {
    if (!enabled || !enableDetailedTiming) return;

    const now = performance.now();
    const frameTime = now - lastFrameTimeRef.current;
    lastFrameTimeRef.current = now;

    // Record frame time if overlays are present
    if (metrics.layerCount > 0) {
      recordOperation('frame', frameTime);
    }
  });

  /**
   * Reset all performance metrics
   */
  const resetMetrics = useCallback(() => {
    operationTimesRef.current = [];
    peakCountRef.current = 0;
    totalOperationsRef.current = 0;
    
    setMetrics({
      layerCount: 0,
      lastOperationTime: 0,
      memoryUsage: 0,
      renderImpact: 0,
      htmlOverlayCount: 0,
      threeDOverlayCount: 0,
      webglOverlayCount: 0,
      averageUpdateTime: 0,
      peakOverlayCount: 0,
      totalOperations: 0,
      overlayMemoryShare: 0
    });
  }, []);

  /**
   * Check if overlay performance is healthy
   */
  const isHealthy = metrics.layerCount <= OVERLAY_PERFORMANCE_THRESHOLDS.MAX_OVERLAY_COUNT &&
                   metrics.averageUpdateTime <= OVERLAY_PERFORMANCE_THRESHOLDS.MAX_UPDATE_TIME &&
                   metrics.renderImpact <= OVERLAY_PERFORMANCE_THRESHOLDS.MAX_RENDER_IMPACT &&
                   metrics.overlayMemoryShare <= OVERLAY_PERFORMANCE_THRESHOLDS.MAX_MEMORY_SHARE;

  /**
   * Generate performance report
   */
  const getPerformanceReport = useCallback((): string => {
    const { 
      layerCount, 
      htmlOverlayCount, 
      threeDOverlayCount, 
      webglOverlayCount,
      averageUpdateTime,
      renderImpact,
      overlayMemoryShare,
      totalOperations,
      peakOverlayCount
    } = metrics;

    return `
Overlay Performance Report:
==========================
Total Overlays: ${layerCount} (Peak: ${peakOverlayCount})
  - HTML: ${htmlOverlayCount}
  - 3D: ${threeDOverlayCount}
  - WebGL: ${webglOverlayCount}

Performance:
  - Average Update Time: ${averageUpdateTime.toFixed(2)}ms
  - Render Impact: ${renderImpact.toFixed(2)}ms
  - Memory Usage: ${overlayMemoryShare.toFixed(2)}MB
  - Total Operations: ${totalOperations}
  - Health Status: ${isHealthy ? 'HEALTHY' : 'DEGRADED'}

Thresholds:
  - Max Overlays: ${OVERLAY_PERFORMANCE_THRESHOLDS.MAX_OVERLAY_COUNT}
  - Max Update Time: ${OVERLAY_PERFORMANCE_THRESHOLDS.MAX_UPDATE_TIME}ms
  - Max Render Impact: ${OVERLAY_PERFORMANCE_THRESHOLDS.MAX_RENDER_IMPACT}ms
  - Max Memory: ${OVERLAY_PERFORMANCE_THRESHOLDS.MAX_MEMORY_SHARE}MB
    `.trim();
  }, [metrics, isHealthy]);

  return {
    metrics,
    isHealthy,
    resetMetrics,
    recordOperation,
    getPerformanceReport
  };
};

/**
 * Hook that integrates overlay performance with existing performance monitoring
 */
export const useIntegratedPerformanceMonitor = (
  overlayOptions: OverlayPerformanceOptions = {},
  basePerformanceMonitor?: any
) => {
  const overlayPerformance = useOverlayPerformance(overlayOptions);
  
  /**
   * Combined performance report
   */
  const getCombinedReport = useCallback(() => {
    let report = overlayPerformance.getPerformanceReport();
    
    if (basePerformanceMonitor) {
      report += '\n\n' + `
Base Performance:
=================
FPS: ${basePerformanceMonitor.metrics.fps}
Memory: ${basePerformanceMonitor.metrics.memoryUsage}MB
Frame Time: ${basePerformanceMonitor.metrics.averageFrameTime}ms
Performance Score: ${basePerformanceMonitor.metrics.performanceScore}
Status: ${basePerformanceMonitor.getPerformanceStatus()}
      `.trim();
    }
    
    return report;
  }, [overlayPerformance, basePerformanceMonitor]);

  return {
    overlay: overlayPerformance,
    base: basePerformanceMonitor,
    getCombinedReport,
    isOverallHealthy: overlayPerformance.isHealthy && 
                     (basePerformanceMonitor ? basePerformanceMonitor.isPerformanceGood() : true)
  };
};

export default useOverlayPerformance;