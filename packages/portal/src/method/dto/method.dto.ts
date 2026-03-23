import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsNumber, IsString, IsOptional, IsObject } from "class-validator";

/**
 * Request body for POST /method/invoke
 */
export class InvokeMethodDto {
  @ApiProperty({
    description: "UID of the entity to invoke the method on",
    example: 730044,
  })
  @IsNumber()
  entityUid: number;

  @ApiProperty({
    description: "Name of the method to invoke",
    example: "addQuantitativeAspect",
  })
  @IsString()
  methodName: string;

  @ApiPropertyOptional({
    description: "Parameters to pass to the method",
    example: {
      aspectKindUid: 790229,
      valueStr: "120",
      unit: 920245,
      unitName: "cm",
    },
  })
  @IsOptional()
  @IsObject()
  params?: Record<string, unknown>;

  @ApiPropertyOptional({
    description:
      "Explicit collection UID for created facts. " +
      "If omitted, falls back to user's default collection.",
    example: 500001,
  })
  @IsOptional()
  @IsNumber()
  collectionUid?: number;
}
