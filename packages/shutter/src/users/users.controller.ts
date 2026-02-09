import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  Request,
  UseGuards,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { IsString, IsEmail, IsOptional, IsBoolean } from 'class-validator';
import { UsersService } from './users.service';
import { AdminGuard } from '../auth/admin.guard';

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

@ApiTags('Users')
@Controller('api/users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @UseGuards(AdminGuard)
  @Get()
  @ApiOperation({ summary: 'List all users (admin only)' })
  @ApiBearerAuth()
  async findAll() {
    return this.usersService.findAll();
  }

  @UseGuards(AdminGuard)
  @Post()
  @ApiOperation({ summary: 'Create a new user (admin only)' })
  @ApiBearerAuth()
  async create(@Body() createUserDto: CreateUserDto) {
    const existingByUsername = await this.usersService.findByUsername(
      createUserDto.username,
    );
    if (existingByUsername) {
      throw new ConflictException('Username already exists');
    }

    const existingByEmail = await this.usersService.findByEmail(
      createUserDto.email,
    );
    if (existingByEmail) {
      throw new ConflictException('Email already exists');
    }

    const user = await this.usersService.create(createUserDto);
    const { password_hash, ...result } = user;
    return result;
  }

  @UseGuards(AdminGuard)
  @Delete(':id')
  @ApiOperation({ summary: 'Delete a user (admin only)' })
  @ApiBearerAuth()
  async delete(@Request() req, @Param('id') id: string) {
    if (Number(id) === req.user.userId) {
      throw new ForbiddenException('Cannot delete your own account');
    }
    const user = await this.usersService.findById(Number(id));
    if (!user) {
      throw new NotFoundException('User not found');
    }
    await this.usersService.delete(Number(id));
    return { message: 'User deleted' };
  }
}
