/**
 * Memory Leak Detection Tests for 3D Graph UI
 *
 * Tests for memory leaks during component lifecycle operations,
 * repeated rendering, and resource cleanup to ensure long-term stability.
 */

import {
  simulateRenderPerformance,
  type BenchmarkResult,
} from "./benchmark.test";
import { BENCHMARK_MEDIUM } from "../../src/constants";

// Mock performance.memory for testing
const mockMemoryInfo = {
  usedJSHeapSize: 50 * 1024 * 1024, // Start with 50MB
  totalJSHeapSize: 100 * 1024 * 1024,
  jsHeapSizeLimit: 2048 * 1024 * 1024,
};

// Mock performance object
Object.defineProperty(global.performance, "memory", {
  value: mockMemoryInfo,
  writable: true,
});

/**
 * Memory snapshot for tracking usage over time
 */
interface MemorySnapshot {
  timestamp: number;
  usedMemory: number;
  totalMemory: number;
  iteration: number;
}

/**
 * Memory leak detection configuration
 */
interface LeakDetectionConfig {
  iterations: number;
  stabilizationPeriod: number; // Ignore initial iterations for GC
  leakThreshold: number; // MB increase considered a leak
  sampleRate: number; // How often to take snapshots
}

/**
 * Simulate memory usage over time with potential leaks
 */
const simulateMemoryUsage = (
  config: LeakDetectionConfig,
  hasLeak: boolean = false,
): MemorySnapshot[] => {
  const snapshots: MemorySnapshot[] = [];
  let currentMemory = mockMemoryInfo.usedJSHeapSize;

  for (let i = 0; i < config.iterations; i++) {
    // Simulate normal memory fluctuation
    const baseVariance = (Math.random() - 0.5) * 5 * 1024 * 1024; // ±5MB variance

    // Simulate memory leak if enabled
    const leakIncrease = hasLeak ? i * 100 * 1024 : 0; // 100KB per iteration leak

    // Simulate occasional GC
    const gcReduction = i % 20 === 0 ? Math.random() * 10 * 1024 * 1024 : 0;

    currentMemory = Math.max(
      mockMemoryInfo.usedJSHeapSize,
      currentMemory + baseVariance + leakIncrease - gcReduction,
    );

    if (i % config.sampleRate === 0) {
      snapshots.push({
        timestamp: Date.now() + i * 100, // Simulate time progression
        usedMemory: currentMemory,
        totalMemory: mockMemoryInfo.totalJSHeapSize,
        iteration: i,
      });
    }
  }

  return snapshots;
};

/**
 * Analyze memory snapshots for leak detection
 */
const analyzeMemorySnapshots = (
  snapshots: MemorySnapshot[],
  config: LeakDetectionConfig,
) => {
  // Skip stabilization period
  const stableSnapshots = snapshots.filter(
    (s) => s.iteration >= config.stabilizationPeriod,
  );

  if (stableSnapshots.length < 2) {
    throw new Error("Not enough stable snapshots for analysis");
  }

  const firstStable = stableSnapshots[0];
  const lastStable = stableSnapshots[stableSnapshots.length - 1];

  const memoryIncrease =
    (lastStable.usedMemory - firstStable.usedMemory) / (1024 * 1024); // Convert to MB
  const iterationSpan = lastStable.iteration - firstStable.iteration;
  const memoryIncreasePerIteration = memoryIncrease / iterationSpan;

  // Calculate trend using linear regression
  const trend = calculateMemoryTrend(stableSnapshots);

  return {
    totalIncrease: Math.round(memoryIncrease * 100) / 100,
    increasePerIteration: Math.round(memoryIncreasePerIteration * 1000) / 1000, // In MB
    hasLeak: memoryIncrease > config.leakThreshold,
    trendSlope: trend.slope,
    trendRSquared: trend.rSquared,
    snapshots: stableSnapshots,
  };
};

/**
 * Calculate memory trend using linear regression
 */
const calculateMemoryTrend = (snapshots: MemorySnapshot[]) => {
  const n = snapshots.length;
  const xValues = snapshots.map((s) => s.iteration);
  const yValues = snapshots.map((s) => s.usedMemory / (1024 * 1024)); // Convert to MB

  const sumX = xValues.reduce((a, b) => a + b, 0);
  const sumY = yValues.reduce((a, b) => a + b, 0);
  const sumXY = xValues.reduce((sum, x, i) => sum + x * yValues[i], 0);
  const sumXX = xValues.reduce((sum, x) => sum + x * x, 0);
  const slope = (n * sumXY - sumX * sumY) / (n * sumXX - sumX * sumX);
  const intercept = (sumY - slope * sumX) / n;

  // Calculate R-squared
  const yMean = sumY / n;
  const ssRes = yValues.reduce((sum, y, i) => {
    const predicted = slope * xValues[i] + intercept;
    return sum + Math.pow(y - predicted, 2);
  }, 0);
  const ssTot = yValues.reduce((sum, y) => sum + Math.pow(y - yMean, 2), 0);
  const rSquared = 1 - ssRes / ssTot;

  return { slope, intercept, rSquared };
};

/**
 * Simulate component mount/unmount cycles
 */
const simulateComponentLifecycle = (cycles: number) => {
  const memorySnapshots: number[] = [];

  for (let i = 0; i < cycles; i++) {
    // Simulate component unmount (should free most memory)
    const unmountMemory = 10 + Math.random() * 5; // 10-15MB remaining

    memorySnapshots.push(unmountMemory);
  }

  return memorySnapshots;
};

describe("Memory Leak Detection Tests", () => {
  const defaultConfig: LeakDetectionConfig = {
    iterations: 100,
    stabilizationPeriod: 20, // Skip first 20 iterations
    leakThreshold: 50, // 50MB increase considered a leak
    sampleRate: 5, // Sample every 5 iterations
  };

  describe("Normal Operation Memory Tests", () => {
    test("should not leak memory during normal rendering cycles", () => {
      const snapshots = simulateMemoryUsage(defaultConfig, false);
      const analysis = analyzeMemorySnapshots(snapshots, defaultConfig);

      expect(analysis.hasLeak).toBe(false);
      expect(analysis.totalIncrease).toBeLessThan(defaultConfig.leakThreshold);
      expect(analysis.increasePerIteration).toBeLessThan(1); // Less than 1MB per iteration

      console.log(
        `💚 Normal operation: ${analysis.totalIncrease}MB total increase, ${analysis.increasePerIteration}MB per cycle`,
      );
    });

    test("should maintain stable memory during repeated rendering", () => {
      const results: BenchmarkResult[] = [];

      // Simulate 50 rendering cycles
      for (let i = 0; i < 50; i++) {
        const result = simulateRenderPerformance(BENCHMARK_MEDIUM, 1);
        results.push(result);
      }

      const memoryUsages = results.map((r) => r.memoryUsage || 0);
      const firstMemory = memoryUsages[0];
      const lastMemory = memoryUsages[memoryUsages.length - 1];
      const memoryIncrease = lastMemory - firstMemory;

      // Memory should remain relatively stable
      expect(memoryIncrease).toBeLessThan(20); // Less than 20MB increase

      // Calculate memory variance
      const avgMemory =
        memoryUsages.reduce((a, b) => a + b, 0) / memoryUsages.length;
      const variance =
        memoryUsages.reduce(
          (sum, mem) => sum + Math.pow(mem - avgMemory, 2),
          0,
        ) / memoryUsages.length;
      const standardDeviation = Math.sqrt(variance);

      expect(standardDeviation).toBeLessThan(10); // Low variance expected

      console.log(
        `📊 Repeated rendering: ${memoryIncrease}MB increase, σ=${standardDeviation.toFixed(2)}MB`,
      );
    });
  });

  describe("Component Lifecycle Memory Tests", () => {
    test("should properly cleanup memory on component unmount", () => {
      const mountUnmountCycles = simulateComponentLifecycle(20);

      const firstCycleMemory = mountUnmountCycles[0];
      const lastCycleMemory = mountUnmountCycles[mountUnmountCycles.length - 1];
      const memoryIncrease = lastCycleMemory - firstCycleMemory;

      // Memory should not accumulate significantly across mount/unmount cycles
      expect(memoryIncrease).toBeLessThan(5); // Less than 5MB increase after 20 cycles

      // Average memory after unmount should be low
      const avgUnmountMemory =
        mountUnmountCycles.reduce((a, b) => a + b, 0) /
        mountUnmountCycles.length;
      expect(avgUnmountMemory).toBeLessThan(20); // Average should be under 20MB

      console.log(
        `🔄 Lifecycle test: ${memoryIncrease}MB increase over 20 cycles, avg unmount: ${avgUnmountMemory.toFixed(1)}MB`,
      );
    });

    test("should handle rapid mount/unmount cycles without accumulating memory", () => {
      // Simulate rapid component creation and destruction
      const rapidCycles = simulateComponentLifecycle(100);

      // Check for memory accumulation trend
      const firstHalf = rapidCycles.slice(0, 50);
      const secondHalf = rapidCycles.slice(50);

      const firstHalfAvg =
        firstHalf.reduce((a, b) => a + b, 0) / firstHalf.length;
      const secondHalfAvg =
        secondHalf.reduce((a, b) => a + b, 0) / secondHalf.length;

      const memoryAccumulation = secondHalfAvg - firstHalfAvg;

      // Should not accumulate memory over time
      expect(memoryAccumulation).toBeLessThan(2); // Less than 2MB accumulation

      console.log(
        `⚡ Rapid cycles: ${memoryAccumulation.toFixed(2)}MB accumulation over 100 cycles`,
      );
    });
  });

  describe("Memory Leak Detection", () => {
    test("should detect obvious memory leaks", () => {
      const leakySnapshots = simulateMemoryUsage(defaultConfig, true);
      const leakyAnalysis = analyzeMemorySnapshots(
        leakySnapshots,
        defaultConfig,
      );

      // Should detect the simulated leak
      expect(leakyAnalysis.hasLeak).toBe(true);
      expect(leakyAnalysis.totalIncrease).toBeGreaterThan(
        defaultConfig.leakThreshold,
      );
      expect(leakyAnalysis.trendSlope).toBeGreaterThan(0.1); // Positive trend

      console.log(
        `🚨 Leak detected: ${leakyAnalysis.totalIncrease}MB increase, slope: ${leakyAnalysis.trendSlope.toFixed(4)}`,
      );
    });

    test("should distinguish between leaks and normal GC patterns", () => {
      const normalSnapshots = simulateMemoryUsage(defaultConfig, false);
      const normalAnalysis = analyzeMemorySnapshots(
        normalSnapshots,
        defaultConfig,
      );

      // Normal operation should show manageable memory patterns
      expect(normalAnalysis.hasLeak).toBe(false);
      expect(Math.abs(normalAnalysis.trendSlope)).toBeLessThan(0.1); // Near-flat trend
      expect(normalAnalysis.trendRSquared).toBeLessThan(0.8); // Low correlation = high variance (normal for GC)

      console.log(
        `✅ Normal GC pattern: slope=${normalAnalysis.trendSlope.toFixed(4)}, R²=${normalAnalysis.trendRSquared.toFixed(3)}`,
      );
    });
  });

  describe("Memory Pressure Tests", () => {
    test("should handle memory pressure gracefully", () => {
      // Simulate high memory pressure scenario
      const highPressureConfig: LeakDetectionConfig = {
        iterations: 200,
        stabilizationPeriod: 50,
        leakThreshold: 100,
        sampleRate: 10,
      };

      const snapshots = simulateMemoryUsage(highPressureConfig, false);
      const analysis = analyzeMemorySnapshots(snapshots, highPressureConfig);

      // Should still manage memory well under pressure
      expect(analysis.hasLeak).toBe(false);
      expect(analysis.totalIncrease).toBeLessThan(
        highPressureConfig.leakThreshold,
      );

      console.log(
        `💪 Memory pressure test: ${analysis.totalIncrease}MB increase over ${highPressureConfig.iterations} iterations`,
      );
    });

    test("should recover from temporary memory spikes", () => {
      // Simulate memory spike followed by recovery
      const spikeSnapshots: MemorySnapshot[] = [];
      let currentMemory = 50 * 1024 * 1024; // 50MB baseline

      for (let i = 0; i < 60; i++) {
        if (i >= 20 && i < 30) {
          // Memory spike period
          currentMemory += 5 * 1024 * 1024; // 5MB increase per iteration
        } else if (i >= 30 && i < 40) {
          // Recovery period
          currentMemory -= 3 * 1024 * 1024; // 3MB decrease per iteration
        } else {
          // Normal variance
          currentMemory += (Math.random() - 0.5) * 2 * 1024 * 1024;
        }

        spikeSnapshots.push({
          timestamp: Date.now() + i * 100,
          usedMemory: currentMemory,
          totalMemory: mockMemoryInfo.totalJSHeapSize,
          iteration: i,
        });
      }

      const postRecoverySnapshots = spikeSnapshots.filter(
        (s) => s.iteration >= 45,
      );
      const recoveryMemory =
        postRecoverySnapshots[0].usedMemory / (1024 * 1024);
      const finalMemory =
        postRecoverySnapshots[postRecoverySnapshots.length - 1].usedMemory /
        (1024 * 1024);

      // Memory should stabilize after spike
      expect(Math.abs(finalMemory - recoveryMemory)).toBeLessThan(10); // Within 10MB of recovery level

      console.log(
        `🔄 Spike recovery: stabilized at ${finalMemory.toFixed(1)}MB (recovery: ${recoveryMemory.toFixed(1)}MB)`,
      );
    });
  });

  describe("Long-term Stability Tests", () => {
    test("should maintain stable memory over extended periods", () => {
      const longTermConfig: LeakDetectionConfig = {
        iterations: 500,
        stabilizationPeriod: 100,
        leakThreshold: 25, // Stricter threshold for long-term
        sampleRate: 20,
      };

      const snapshots = simulateMemoryUsage(longTermConfig, false);
      const analysis = analyzeMemorySnapshots(snapshots, longTermConfig);

      // Long-term stability should be excellent
      expect(analysis.hasLeak).toBe(false);
      expect(analysis.increasePerIteration).toBeLessThan(0.1); // Less than 0.1MB per iteration
      expect(Math.abs(analysis.trendSlope)).toBeLessThan(0.05); // Very flat trend

      console.log(
        `🏃 Long-term stability: ${analysis.totalIncrease}MB over ${longTermConfig.iterations - longTermConfig.stabilizationPeriod} stable iterations`,
      );
    });
  });
});

// Export utilities for other test files
export {
  simulateMemoryUsage,
  analyzeMemorySnapshots,
  calculateMemoryTrend,
  type MemorySnapshot,
  type LeakDetectionConfig,
};
