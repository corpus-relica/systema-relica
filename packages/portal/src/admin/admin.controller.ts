import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  ForbiddenException,
} from "@nestjs/common";
import { ApiTags, ApiOperation, ApiBearerAuth } from "@nestjs/swagger";
import { User } from "../shared/decorators/user.decorator";
import { ShutterRestClientService } from "../shared/services/shutter-rest-client.service";

class CreateUserDto {
  email: string;
  username: string;
  password: string;
  first_name: string;
  last_name: string;
  is_admin?: boolean;
}

@ApiTags("Admin")
@Controller("admin/users")
@ApiBearerAuth()
export class AdminController {
  constructor(private readonly shutterClient: ShutterRestClientService) {}

  @Get()
  @ApiOperation({ summary: "List all users (admin only)" })
  async listUsers(@User() user: any) {
    if (!user.isAdmin) {
      throw new ForbiddenException("Admin access required");
    }
    return this.shutterClient.listUsers(user.jwt);
  }

  @Post()
  @ApiOperation({ summary: "Create a new user (admin only)" })
  async createUser(@User() user: any, @Body() body: CreateUserDto) {
    if (!user.isAdmin) {
      throw new ForbiddenException("Admin access required");
    }
    return this.shutterClient.createUser(body, user.jwt);
  }

  @Delete(":id")
  @ApiOperation({ summary: "Delete a user (admin only)" })
  async deleteUser(@User() user: any, @Param("id") id: string) {
    if (!user.isAdmin) {
      throw new ForbiddenException("Admin access required");
    }
    return this.shutterClient.deleteUser(Number(id), user.jwt);
  }
}
