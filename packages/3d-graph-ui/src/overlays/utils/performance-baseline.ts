/**
 * Performance baseline establishment and monitoring for overlay system
 */

import React from 'react';
import { OverlayPerformanceData } from '../hooks/useOverlayPerformance';

/**
 * Performance baseline data structure
 */
export interface PerformanceBaseline {
  /** Timestamp when baseline was established */
  timestamp: number;
  /** Browser information */
  browser: {
    userAgent: string;
    vendor: string;
    platform: string;
  };
  /** Hardware capabilities */
  hardware: {
    deviceMemory?: number;
    hardwareConcurrency: number;
    maxTouchPoints: number;
  };
  /** Graphics capabilities */
  graphics: {
    webglSupported: boolean;
    webgl2Supported: boolean;
    maxTextureSize?: number;
    renderer?: string;
  };
  /** Baseline performance metrics */
  baseline: {
    /** Target FPS for this device */
    targetFPS: number;
    /** Maximum recommended overlay count */
    maxOverlayCount: number;
    /** Expected operation time (ms) */
    expectedOperationTime: number;
    /** Memory budget for overlays (MB) */
    memoryBudget: number;
    /** Render impact budget (ms) */
    renderBudget: number;
  };
  /** Performance test results */
  testResults: {
    /** Time to create 10 overlays (ms) */
    overlayCreationTime: number;
    /** Time to update 10 overlays (ms) */
    overlayUpdateTime: number;
    /** Time to remove 10 overlays (ms) */
    overlayRemovalTime: number;
    /** Memory usage with 10 overlays (MB) */
    memoryWithOverlays: number;
  };
}

/**
 * Performance category classifications
 */
export enum PerformanceCategory {
  HIGH_END = 'high-end',
  MID_RANGE = 'mid-range', 
  LOW_END = 'low-end',
  MOBILE = 'mobile',
  UNKNOWN = 'unknown'
}

/**
 * Establish performance baseline for the current device
 */
export class PerformanceBaselineManager {
  private baseline: PerformanceBaseline | null = null;
  private category: PerformanceCategory = PerformanceCategory.UNKNOWN;

  /**
   * Initialize and establish performance baseline
   */
  async establishBaseline(): Promise<PerformanceBaseline> {
    console.log('Establishing overlay performance baseline...');
    
    const startTime = performance.now();
    
    // Gather device information
    const deviceInfo = this.gatherDeviceInfo();
    const graphicsInfo = await this.gatherGraphicsInfo();
    
    // Run performance tests
    const testResults = await this.runPerformanceTests();
    
    // Determine performance category
    this.category = this.determinePerformanceCategory(deviceInfo, testResults);
    
    // Calculate baseline metrics based on category
    const baselineMetrics = this.calculateBaselineMetrics(this.category, testResults);
    
    this.baseline = {
      timestamp: Date.now(),
      browser: {
        userAgent: navigator.userAgent,
        vendor: navigator.vendor,
        platform: navigator.platform
      },
      hardware: deviceInfo,
      graphics: graphicsInfo,
      baseline: baselineMetrics,
      testResults
    };
    
    const duration = performance.now() - startTime;
    console.log(`Baseline established in ${duration.toFixed(2)}ms for ${this.category} device`);
    
    return this.baseline;
  }

  /**
   * Get current performance baseline
   */
  getBaseline(): PerformanceBaseline | null {
    return this.baseline;
  }

  /**
   * Get performance category
   */
  getCategory(): PerformanceCategory {
    return this.category;
  }

  /**
   * Check if current performance meets baseline expectations
   */
  checkPerformanceAgainstBaseline(metrics: OverlayPerformanceData): {
    status: 'excellent' | 'good' | 'degraded' | 'poor';
    issues: string[];
    recommendations: string[];
  } {
    if (!this.baseline) {
      return {
        status: 'poor',
        issues: ['No baseline established'],
        recommendations: ['Run establishBaseline() first']
      };
    }

    const issues: string[] = [];
    const recommendations: string[] = [];

    // Check overlay count
    if (metrics.layerCount > this.baseline.baseline.maxOverlayCount) {
      issues.push(`Overlay count (${metrics.layerCount}) exceeds recommended maximum (${this.baseline.baseline.maxOverlayCount})`);
      recommendations.push('Consider reducing the number of active overlays');
    }

    // Check operation time
    if (metrics.averageUpdateTime > this.baseline.baseline.expectedOperationTime * 2) {
      issues.push(`Update time (${metrics.averageUpdateTime.toFixed(2)}ms) is much slower than expected (${this.baseline.baseline.expectedOperationTime}ms)`);
      recommendations.push('Optimize overlay content complexity');
    }

    // Check memory usage
    if (metrics.overlayMemoryShare > this.baseline.baseline.memoryBudget) {
      issues.push(`Memory usage (${metrics.overlayMemoryShare.toFixed(2)}MB) exceeds budget (${this.baseline.baseline.memoryBudget}MB)`);
      recommendations.push('Reduce overlay content size or implement memory optimization');
    }

    // Check render impact
    if (metrics.renderImpact > this.baseline.baseline.renderBudget) {
      issues.push(`Render impact (${metrics.renderImpact.toFixed(2)}ms) exceeds budget (${this.baseline.baseline.renderBudget}ms)`);
      recommendations.push('Simplify overlay rendering or reduce layer count');
    }

    // Determine status
    let status: 'excellent' | 'good' | 'degraded' | 'poor';
    if (issues.length === 0) {
      status = 'excellent';
    } else if (issues.length <= 1) {
      status = 'good';
    } else if (issues.length <= 2) {
      status = 'degraded';
    } else {
      status = 'poor';
    }

    return { status, issues, recommendations };
  }

  /**
   * Gather device hardware information
   */
  private gatherDeviceInfo() {
    return {
      deviceMemory: (navigator as any).deviceMemory,
      hardwareConcurrency: navigator.hardwareConcurrency,
      maxTouchPoints: navigator.maxTouchPoints
    };
  }

  /**
   * Gather graphics capabilities
   */
  private async gatherGraphicsInfo() {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl');
    const gl2 = canvas.getContext('webgl2');
    
    let maxTextureSize: number | undefined;
    let renderer: string | undefined;
    
    if (gl) {
      maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
      if (debugInfo) {
        renderer = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL);
      }
    }
    
    return {
      webglSupported: !!gl,
      webgl2Supported: !!gl2,
      maxTextureSize,
      renderer
    };
  }

  /**
   * Run synthetic performance tests
   */
  private async runPerformanceTests() {
    // Create a temporary overlay manager for testing
    const { OverlayManager } = await import('../OverlayManager');
    const testManager = new OverlayManager();
    
    // Test overlay creation
    const creationStart = performance.now();
    const testLayers = [];
    for (let i = 0; i < 10; i++) {
      const layer = {
        id: `test-${i}`,
        type: 'html' as const,
        content: React.createElement('div', { key: `test-${i}` }, 'Test'),
        zIndex: i,
        visible: true,
        interactive: true
      };
      testManager.addLayer(layer);
      testLayers.push(layer);
    }
    const overlayCreationTime = performance.now() - creationStart;

    // Test overlay updates
    const updateStart = performance.now();
    testLayers.forEach((layer, i) => {
      testManager.updateLayer(layer.id, { zIndex: i + 100 });
    });
    const overlayUpdateTime = performance.now() - updateStart;

    // Measure memory (rough estimate)
    const memoryWithOverlays = this.estimateMemoryUsage();

    // Test overlay removal
    const removalStart = performance.now();
    testLayers.forEach(layer => {
      testManager.removeLayer(layer.id);
    });
    const overlayRemovalTime = performance.now() - removalStart;

    return {
      overlayCreationTime,
      overlayUpdateTime,
      overlayRemovalTime,
      memoryWithOverlays
    };
  }

  /**
   * Estimate current memory usage
   */
  private estimateMemoryUsage(): number {
    if ('memory' in performance) {
      const memoryInfo = (performance as any).memory;
      return memoryInfo.usedJSHeapSize / (1024 * 1024);
    }
    return 0;
  }

  /**
   * Determine performance category based on device capabilities
   */
  private determinePerformanceCategory(
    deviceInfo: any, 
    testResults: any
  ): PerformanceCategory {
    const isMobile = /Mobi|Android/i.test(navigator.userAgent);
    
    if (isMobile) {
      return PerformanceCategory.MOBILE;
    }

    // High-end: Fast operations, lots of memory
    if (testResults.overlayCreationTime < 5 && 
        (deviceInfo.deviceMemory || 8) >= 8 && 
        deviceInfo.hardwareConcurrency >= 8) {
      return PerformanceCategory.HIGH_END;
    }
    
    // Low-end: Slow operations, limited memory
    if (testResults.overlayCreationTime > 20 || 
        (deviceInfo.deviceMemory || 4) <= 2 || 
        deviceInfo.hardwareConcurrency <= 2) {
      return PerformanceCategory.LOW_END;
    }
    
    // Mid-range: Everything else
    return PerformanceCategory.MID_RANGE;
  }

  /**
   * Calculate baseline metrics based on performance category
   */
  private calculateBaselineMetrics(
    category: PerformanceCategory, 
    testResults: any
  ) {
    const configs = {
      [PerformanceCategory.HIGH_END]: {
        targetFPS: 60,
        maxOverlayCount: 50,
        expectedOperationTime: 2.0,
        memoryBudget: 100,
        renderBudget: 8.0
      },
      [PerformanceCategory.MID_RANGE]: {
        targetFPS: 60,
        maxOverlayCount: 25,
        expectedOperationTime: 4.0,
        memoryBudget: 50,
        renderBudget: 12.0
      },
      [PerformanceCategory.LOW_END]: {
        targetFPS: 30,
        maxOverlayCount: 10,
        expectedOperationTime: 8.0,
        memoryBudget: 20,
        renderBudget: 16.0
      },
      [PerformanceCategory.MOBILE]: {
        targetFPS: 30,
        maxOverlayCount: 15,
        expectedOperationTime: 6.0,
        memoryBudget: 30,
        renderBudget: 14.0
      },
      [PerformanceCategory.UNKNOWN]: {
        targetFPS: 30,
        maxOverlayCount: 20,
        expectedOperationTime: 5.0,
        memoryBudget: 40,
        renderBudget: 12.0
      }
    };

    return configs[category];
  }

  /**
   * Save baseline to localStorage for persistence
   */
  saveBaseline(): void {
    if (this.baseline) {
      localStorage.setItem('overlay-performance-baseline', JSON.stringify({
        baseline: this.baseline,
        category: this.category
      }));
    }
  }

  /**
   * Load baseline from localStorage
   */
  loadBaseline(): boolean {
    try {
      const saved = localStorage.getItem('overlay-performance-baseline');
      if (saved) {
        const data = JSON.parse(saved);
        this.baseline = data.baseline;
        this.category = data.category;
        
        // Check if baseline is recent (within 7 days)
        const age = Date.now() - this.baseline.timestamp;
        const weekInMs = 7 * 24 * 60 * 60 * 1000;
        
        if (age > weekInMs) {
          console.log('Baseline is older than 7 days, consider re-establishing');
          return false;
        }
        
        return true;
      }
    } catch (error) {
      console.warn('Failed to load performance baseline:', error);
    }
    return false;
  }
}

/**
 * Global performance baseline manager instance
 */
export const performanceBaselineManager = new PerformanceBaselineManager();

/**
 * Initialize performance baseline (load existing or establish new)
 */
export const initializePerformanceBaseline = async (): Promise<PerformanceBaseline> => {
  if (!performanceBaselineManager.loadBaseline()) {
    const baseline = await performanceBaselineManager.establishBaseline();
    performanceBaselineManager.saveBaseline();
    return baseline;
  }
  return performanceBaselineManager.getBaseline()!;
};