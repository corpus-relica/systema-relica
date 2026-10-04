import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsNumber,
  IsString,
  IsOptional,
  IsObject,
  IsBoolean,
  IsArray,
} from "class-validator";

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

export class DefineMethodDto {
  @ApiProperty({ description: "Name for the new method", example: "cook" })
  @IsString()
  name: string;

  @ApiProperty({
    description: "UID of the kind to wire this method to",
    example: 730044,
  })
  @IsNumber()
  kindUid: number;

  @ApiProperty({
    description: "Parameter definitions",
    example: [{ name: "temperature", type: "uid", required: true }],
  })
  @IsArray()
  params: any[];

  @ApiProperty({ description: "DSL body for the method" })
  @IsString()
  dsl: string;

  @ApiPropertyOptional({ description: "Return entry declarations" })
  @IsOptional()
  @IsArray()
  returns?: any[];

  @ApiPropertyOptional({ description: "Human-readable description" })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({
    description:
      "If true, wire as static method (1727) instead of instance (2069)",
  })
  @IsOptional()
  @IsBoolean()
  isStatic?: boolean;
}

export class UpdateMethodDefinitionDto {
  @ApiPropertyOptional({ description: "Updated DSL body" })
  @IsOptional()
  @IsString()
  dsl?: string;

  @ApiPropertyOptional({ description: "Updated parameter definitions" })
  @IsOptional()
  @IsArray()
  params?: any[];

  @ApiPropertyOptional({ description: "Updated return entry declarations" })
  @IsOptional()
  @IsArray()
  returns?: any[];

  @ApiPropertyOptional({ description: "Updated description" })
  @IsOptional()
  @IsString()
  description?: string;
}
