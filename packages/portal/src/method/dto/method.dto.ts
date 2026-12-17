import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsUid } from "../../shared/pipes";
import type { Uid } from "@relica/types";
import {
  IsString,
  IsOptional,
  IsObject,
  IsBoolean,
  IsArray,
  IsNotEmpty,
} from "class-validator";

/**
 * Request body for POST /method/invoke
 */
export class InvokeMethodDto {
  @ApiProperty({
    description: "UID of the entity to invoke the method on, as text",
    example: "730044",
  })
  @IsUid()
  entityUid: Uid;

  @ApiProperty({
    description: "Name of the method to invoke",
    example: "addQuantitativeAspect",
  })
  @IsString()
  methodName: string;

  @ApiPropertyOptional({
    description: "Parameters to pass to the method",
    example: {
      aspectKindUid: "790229",
      valueStr: "120",
      unit: "920245",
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
    example: "500001",
  })
  @IsOptional()
  @IsUid()
  collectionUid?: Uid;
}

export class DefineMethodDto {
  @ApiProperty({ description: "Name for the new method", example: "cook" })
  @IsString()
  name: string;

  @ApiProperty({
    description: "UID of the kind to wire this method to, as text",
    example: "730044",
  })
  @IsUid()
  kindUid: Uid;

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

/** The preview's key, sent with the write it previewed (#1327). */
const KEY_DOC = {
  description:
    "The `key` the matching preview answered; the write is refused as `changed` if the method or its mounts changed since",
};

export class DefineMethodWithKeyDto extends DefineMethodDto {
  @ApiProperty(KEY_DOC)
  @IsString()
  @IsNotEmpty()
  key: string;
}

export class UpdateMethodDefinitionWithKeyDto extends UpdateMethodDefinitionDto {
  @ApiProperty(KEY_DOC)
  @IsString()
  @IsNotEmpty()
  key: string;
}
