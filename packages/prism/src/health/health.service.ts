import { Injectable } from '@nestjs/common';
import { CacheService } from '../cache/cache.service';

export interface ServiceHealth {
  service: string;
  status: 'healthy' | 'unhealthy' | 'degraded';
  lastCheck: string;
  details?: any;
}

export interface SystemHealth {
  overall: 'healthy' | 'unhealthy' | 'degraded';
  services: ServiceHealth[];
  timestamp: string;
}

@Injectable()
export class HealthService {
  constructor(
    private cacheService: CacheService,
  ) {}

  async checkCacheHealth(): Promise<ServiceHealth> {
    try {
      const rebuildStatus = this.cacheService.getRebuildStatus();
      const status = rebuildStatus.status === 'error' ? 'unhealthy' : 'healthy';

      return {
        service: 'cache',
        status,
        lastCheck: new Date().toISOString(),
        details: {
          rebuildStatus: rebuildStatus.status,
          progress: rebuildStatus.progress,
        },
      };
    } catch (error) {
      return {
        service: 'cache',
        status: 'unhealthy',
        lastCheck: new Date().toISOString(),
        details: { error: error.message },
      };
    }
  }

  async checkSystemHealth(): Promise<SystemHealth> {
    const cacheHealth = await this.checkCacheHealth();

    const services = [cacheHealth];

    // Determine overall health
    const unhealthyServices = services.filter(s => s.status === 'unhealthy');
    const degradedServices = services.filter(s => s.status === 'degraded');

    let overall: 'healthy' | 'unhealthy' | 'degraded' = 'healthy';
    if (unhealthyServices.length > 0) {
      overall = 'unhealthy';
    } else if (degradedServices.length > 0) {
      overall = 'degraded';
    }

    return {
      overall,
      services,
      timestamp: new Date().toISOString(),
    };
  }
}