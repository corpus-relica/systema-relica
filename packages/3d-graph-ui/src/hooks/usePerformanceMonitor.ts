/**
 * Performance Monitoring Hook for 3D Graph UI
 * 
 * Provides real-time monitoring of FPS, memory usage, and rendering performance
 * for development debugging and performance optimization.
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { useFrame } from '@react-three/fiber';
import { TARGET_FPS } from '../constants';

/**
 * Performance metrics interface
 */
export interface PerformanceMetrics {
  /** Current frames per second */
  fps: number;
  /** Memory usage in MB */
  memoryUsage: number;
  /** Number of active nodes being rendered */
  activeNodes: number;
  /** Physics simulation step time in milliseconds */
  physicsStepTime: number;
  /** Frame render time in milliseconds */
  renderTime: number;
  /** Average frame time over last 60 frames */
  averageFrameTime: number;
  /** Peak memory usage during session */
  peakMemoryUsage: number;
  /** Total frames rendered */
  totalFrames: number;
  /** Performance score (0-100, higher is better) */
  performanceScore: number;
}

/**
 * Performance monitoring options
 */
export interface PerformanceMonitorOptions {
  /** Enable FPS monitoring (default: true) */
  enableFPS?: boolean;
  /** Enable memory monitoring (default: true) */
  enableMemory?: boolean;
  /** Update interval in milliseconds (default: 1000) for memory checks */
  updateInterval?: number;
  /** Number of frames to average for FPS calculation (default: 60) */
  frameHistorySize?: number;
  /** Enable detailed timing metrics (default: false) - may impact performance */
  enableDetailedTiming?: boolean;
  /** Callback for performance threshold violations */
  onPerformanceIssue?: (metrics: PerformanceMetrics, issue: string) => void;
}

/**
 * Performance issue thresholds
 */
const PERFORMANCE_THRESHOLDS = {
  LOW_FPS: TARGET_FPS * 0.8, // 80% of target FPS
  HIGH_FRAME_TIME: 1000 / TARGET_FPS * 1.5, // 150% of target frame time
  HIGH_MEMORY: 500, // 500MB
  MEMORY_LEAK_THRESHOLD: 50, // 50MB increase over baseline
} as const;

/**
 * Memory monitoring utilities
 */
const getMemoryUsage = (): number => {
  if ('memory' in performance) {
    // Chrome/Edge
    const memoryInfo = (performance as Record<string, any>).memory;
    return memoryInfo.usedJSHeapSize / (1024 * 1024); // Convert to MB
  } else if ('measureUserAgentSpecificMemory' in performance) {
    // Experimental API
    return 0; // Would need async handling
  }
  return 0; // Fallback for unsupported browsers
};

/**
 * Custom hook for monitoring 3D graph performance
 * 
 * @param options Configuration options for performance monitoring
 * @returns Performance metrics and control functions
 */
export const usePerformanceMonitor = (
  options: PerformanceMonitorOptions = {}
) => {
  const {
    enableFPS = true,
    enableMemory = true,
    updateInterval = 1000,
    frameHistorySize = 60,
    onPerformanceIssue,
  } = options;

  // Performance metrics state
  const [metrics, setMetrics] = useState<PerformanceMetrics>({
    fps: 0,
    memoryUsage: 0,
    activeNodes: 0,
    physicsStepTime: 0,
    renderTime: 0,
    averageFrameTime: 0,
    peakMemoryUsage: 0,
    totalFrames: 0,
    performanceScore: 100,
  });

  // Internal tracking refs
  const frameTimesRef = useRef<number[]>([]);
  const lastFrameTimeRef = useRef(performance.now());
  const memoryBaselineRef = useRef<number>(0);
  const totalFramesRef = useRef(0);
  const peakMemoryRef = useRef(0);

  // FPS calculation
  const updateFPS = useCallback(() => {
    if (!enableFPS) return;

    const now = performance.now();
    const deltaTime = now - lastFrameTimeRef.current;
    lastFrameTimeRef.current = now;

    // Add frame time to history
    frameTimesRef.current.push(deltaTime);
    if (frameTimesRef.current.length > frameHistorySize) {
      frameTimesRef.current.shift();
    }

    // Calculate FPS and average frame time
    const averageFrameTime = frameTimesRef.current.reduce((a, b) => a + b, 0) / frameTimesRef.current.length;
    const fps = 1000 / averageFrameTime;

    totalFramesRef.current++;

    // Update metrics
    setMetrics(prev => ({
      ...prev,
      fps: Math.round(fps),
      averageFrameTime: Math.round(averageFrameTime * 100) / 100,
      renderTime: Math.round(deltaTime * 100) / 100,
      totalFrames: totalFramesRef.current,
    }));

    // Check for performance issues
    if (onPerformanceIssue) {
      if (fps < PERFORMANCE_THRESHOLDS.LOW_FPS) {
        onPerformanceIssue(metrics, `Low FPS detected: ${fps.toFixed(1)} < ${PERFORMANCE_THRESHOLDS.LOW_FPS}`);
      }
      if (deltaTime > PERFORMANCE_THRESHOLDS.HIGH_FRAME_TIME) {
        onPerformanceIssue(metrics, `High frame time detected: ${deltaTime.toFixed(1)}ms`);
      }
    }
  }, [enableFPS, frameHistorySize, metrics, onPerformanceIssue]);

  // Memory monitoring
  useEffect(() => {
    if (!enableMemory) return;

    const updateMemory = () => {
      const currentMemory = getMemoryUsage();
      
      // Set baseline on first measurement
      if (memoryBaselineRef.current === 0) {
        memoryBaselineRef.current = currentMemory;
      }

      // Update peak memory
      if (currentMemory > peakMemoryRef.current) {
        peakMemoryRef.current = currentMemory;
      }

      setMetrics(prev => ({
        ...prev,
        memoryUsage: Math.round(currentMemory * 100) / 100,
        peakMemoryUsage: Math.round(peakMemoryRef.current * 100) / 100,
      }));

      // Check for memory issues
      if (onPerformanceIssue) {
        if (currentMemory > PERFORMANCE_THRESHOLDS.HIGH_MEMORY) {
          onPerformanceIssue(metrics, `High memory usage: ${currentMemory.toFixed(1)}MB`);
        }
        
        const memoryIncrease = currentMemory - memoryBaselineRef.current;
        if (memoryIncrease > PERFORMANCE_THRESHOLDS.MEMORY_LEAK_THRESHOLD) {
          onPerformanceIssue(metrics, `Potential memory leak: ${memoryIncrease.toFixed(1)}MB increase`);
        }
      }
    };

    // Initial measurement
    updateMemory();

    // Set up interval
    const interval = setInterval(updateMemory, updateInterval);
    return () => clearInterval(interval);
  }, [enableMemory, metrics, onPerformanceIssue, updateInterval]);

  // Performance score calculation
  useEffect(() => {
    const fpsScore = Math.min(100, (metrics.fps / TARGET_FPS) * 100);
    const memoryScore = Math.max(0, 100 - (metrics.memoryUsage / 100)); // Penalize high memory usage
    const frameTimeScore = Math.max(0, 100 - ((metrics.averageFrameTime - (1000 / TARGET_FPS)) * 2));
    
    const performanceScore = Math.round((fpsScore + memoryScore + frameTimeScore) / 3);
    
    setMetrics(prev => ({
      ...prev,
      performanceScore: Math.max(0, Math.min(100, performanceScore)),
    }));
  }, [metrics.fps, metrics.memoryUsage, metrics.averageFrameTime]);

  // Frame monitoring hook
  useFrame(() => {
    updateFPS();
  });

  // Control functions
  const resetMetrics = useCallback(() => {
    frameTimesRef.current = [];
    totalFramesRef.current = 0;
    memoryBaselineRef.current = getMemoryUsage();
    peakMemoryRef.current = 0;
    
    setMetrics({
      fps: 0,
      memoryUsage: 0,
      activeNodes: 0,
      physicsStepTime: 0,
      renderTime: 0,
      averageFrameTime: 0,
      peakMemoryUsage: 0,
      totalFrames: 0,
      performanceScore: 100,
    });
  }, []);

  const updateActiveNodes = useCallback((count: number) => {
    setMetrics(prev => ({ ...prev, activeNodes: count }));
  }, []);

  const updatePhysicsStepTime = useCallback((time: number) => {
    setMetrics(prev => ({ ...prev, physicsStepTime: Math.round(time * 100) / 100 }));
  }, []);

  // Performance status helpers
  const getPerformanceStatus = useCallback(() => {
    if (metrics.performanceScore >= 80) return 'excellent';
    if (metrics.performanceScore >= 60) return 'good';
    if (metrics.performanceScore >= 40) return 'fair';
    return 'poor';
  }, [metrics.performanceScore]);

  const isPerformanceGood = useCallback(() => {
    return metrics.fps >= PERFORMANCE_THRESHOLDS.LOW_FPS &&
           metrics.memoryUsage < PERFORMANCE_THRESHOLDS.HIGH_MEMORY &&
           metrics.averageFrameTime < PERFORMANCE_THRESHOLDS.HIGH_FRAME_TIME;
  }, [metrics]);

  return {
    metrics,
    resetMetrics,
    updateActiveNodes,
    updatePhysicsStepTime,
    getPerformanceStatus,
    isPerformanceGood,
    isSupported: {
      memory: 'memory' in performance,
      timing: 'now' in performance,
    },
  };
};

/**
 * Performance monitoring context for debugging
 */
export const usePerformanceDebugger = (enabled: boolean = false) => {
  const monitor = usePerformanceMonitor({
    enableDetailedTiming: enabled,
    onPerformanceIssue: enabled ? (metrics, issue) => {
      console.warn(`[Performance Issue] ${issue}`, metrics);
    } : undefined,
  });

  useEffect(() => {
    if (!enabled) return;

    const logPerformance = () => {
      console.table({
        'FPS': monitor.metrics.fps,
        'Memory (MB)': monitor.metrics.memoryUsage,
        'Frame Time (ms)': monitor.metrics.averageFrameTime,
        'Performance Score': monitor.metrics.performanceScore,
        'Status': monitor.getPerformanceStatus(),
      });
    };

    const interval = setInterval(logPerformance, 5000); // Log every 5 seconds
    return () => clearInterval(interval);
  }, [enabled, monitor]);

  return monitor;
};

export default usePerformanceMonitor;