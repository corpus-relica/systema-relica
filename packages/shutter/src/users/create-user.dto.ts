import { IsString, IsEmail, IsOptional, IsBoolean } from "class-validator";

export class CreateUserDto {
  @IsEmail()
  email: string;

  @IsString()
  username: string;

  @IsString()
  password: string;

  @IsString()
  first_name: string;

  @IsString()
  last_name: string;

  @IsOptional()
  @IsBoolean()
  is_admin?: boolean;
}
