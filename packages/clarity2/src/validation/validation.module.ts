import { Module } from "@nestjs/common";
import { ModelValidationService } from "./model-validation.service";
import { ModelTypeDetectorService } from "./model-type-detector.service";

@Module({
  providers: [ModelValidationService, ModelTypeDetectorService],
  exports: [ModelValidationService, ModelTypeDetectorService],
})
export class ValidationModule {}
