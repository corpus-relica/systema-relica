// import { IsString, IsInt } from 'class-validator';
import { ApiProperty } from "@nestjs/swagger";
import { Uid } from "@relica/types";

export class UpdateCollectionDto {
  @ApiProperty({ description: "Fact UID" })
  // @IsInt()
  fact_uid: Uid;

  @ApiProperty({ description: "Collection UID" })
  // @IsInt()
  collection_uid: Uid;

  @ApiProperty({ description: "Collection Name" })
  // @IsString()
  collection_name: string;
}

export class UpdateNameDto {
  @ApiProperty({ description: "Fact UID" })
  // @IsInt()
  fact_uid: Uid;

  @ApiProperty({ description: "Entity Name" })
  // @IsString()
  name: string;
}

export class BlanketRenameDto {
  @ApiProperty({ description: "Entity UID" })
  // @IsInt()
  entity_uid: Uid;

  @ApiProperty({ description: "Entity Name" })
  // @IsString()
  name: string;
}

export class CreateDateDto {
  @ApiProperty({ description: "Date UID" })
  // @IsInt()
  date_uid: Uid;

  @ApiProperty({ description: "Collection UID" })
  // @IsInt()
  collection_uid: Uid;

  @ApiProperty({ description: "Collection Name" })
  // @IsString()
  collection_name: string;
}

export class AddSynonymDto {
  @ApiProperty({ description: "Entity UID" })
  // @IsInt()
  uid: Uid;

  @ApiProperty({ description: "Synonym" })
  // @IsString()
  synonym: string;
}
