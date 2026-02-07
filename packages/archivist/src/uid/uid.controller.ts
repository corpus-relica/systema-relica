import { Controller, Post, Body, Get, Query, Logger } from '@nestjs/common';
import { ApiBody } from '@nestjs/swagger';
import { UIDService } from './uid.service';
// import { SendEventDto, startTransactionDto } from './transaction.dto';

@Controller('uid')
export class UIDController {
  private readonly logger = new Logger(UIDController.name);

  constructor(private readonly uidService: UIDService) {}

  @Get('reserve-uid')
  async getReserveUID(@Query('n') n: string) {
    // TODO: Add type parameter to allow clients to specify fact vs entity UIDs
    // Currently defaults to entity UIDs (most common use case)
    // See: docs/dev/uid-service-ambiguous-cases-analysis.md
    return this.uidService.reserveEntityUID(parseInt(n));
  }
}
