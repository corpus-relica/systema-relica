import { Controller, Get } from '@nestjs/common';
import { PostgresService } from '../database/postgres.service';

interface HealthStatus {
  status: 'healthy' | 'unhealthy';
  services: {
    postgres: boolean;
  };
  timestamp: string;
}

@Controller('health')
export class HealthController {
  constructor(
    private readonly postgresService: PostgresService,
  ) {}

  @Get()
  async checkHealth(): Promise<HealthStatus> {
    const postgresHealthy = await this.checkPostgres();

    return {
      status: postgresHealthy ? 'healthy' : 'unhealthy',
      services: {
        postgres: postgresHealthy,
      },
      timestamp: new Date().toISOString(),
    };
  }

  private async checkPostgres(): Promise<boolean> {
    try {
      return await this.postgresService.healthCheck();
    } catch (error) {
      return false;
    }
  }
}