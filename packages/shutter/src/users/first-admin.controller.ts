import {
  Body,
  ConflictException,
  Controller,
  Post,
  UseGuards,
} from "@nestjs/common";
import { IsEmail, IsString } from "class-validator";
import { Public } from "../auth/auth.decorator";
import { InternalServiceGuard } from "../auth/internal-service.guard";
import { UsersService } from "./users.service";
import { AccountProvisioningService } from "./account-provisioning.service";

export const FIRST_ADMIN_TAKEN_MESSAGE =
  "Setup's first admin can only be made while no account exists";

export class FirstAdminDto {
  @IsEmail()
  email: string;

  @IsString()
  username: string;

  @IsString()
  password: string;
}

/**
 * Setup's first admin (#1382). Prism calls this at the end of setup, once the
 * library is loaded, so setup's admin is made exactly like any other account
 * (person, owned default). There is no admin yet to call `POST /api/users`,
 * so it is internal instead: public to the JWT guard and loopback-only, like
 * collection-owners. It refuses once any account exists. The person is named
 * after the username: setup asks for no first or last name.
 */
@Public()
@Controller("api/internal/first-admin")
@UseGuards(InternalServiceGuard)
export class FirstAdminController {
  constructor(
    private readonly usersService: UsersService,
    private readonly accountProvisioning: AccountProvisioningService,
  ) {}

  @Post()
  async create(@Body() dto: FirstAdminDto) {
    if ((await this.usersService.count()) > 0) {
      throw new ConflictException(FIRST_ADMIN_TAKEN_MESSAGE);
    }
    return this.accountProvisioning.createAccount({
      email: dto.email,
      username: dto.username,
      password: dto.password,
      first_name: "",
      last_name: "",
      is_admin: true,
    });
  }
}
