import { Module } from '@nestjs/common';
import { ExportService } from './export.service';
import { ExcelExportService } from './excel-export.service';
import { GelQueryService } from './gel-query.service';
import { ServicesModule } from '../services/services.module';

@Module({
  imports: [ServicesModule],
  providers: [ExportService, ExcelExportService, GelQueryService],  
  exports: [ExportService, ExcelExportService, GelQueryService],
})
export class ExportModule {}