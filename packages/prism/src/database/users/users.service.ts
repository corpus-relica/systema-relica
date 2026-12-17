import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { User } from "../entities/user.entity";

/**
 * Prism's only remaining use of Shutter's tables: a reset empties them.
 * Setup's admin is made by Shutter, like any other account (#1382).
 */
@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private usersRepository: Repository<User>,
  ) {}

  async clearAllUsers(): Promise<void> {
    // Clear dependent tables first to avoid foreign key constraint violations
    await this.usersRepository.query("DELETE FROM refresh_tokens");
    await this.usersRepository.query("DELETE FROM access_tokens");
    await this.usersRepository.query("DELETE FROM user_settings");
    // Use DELETE instead of TRUNCATE to properly handle foreign key constraints
    await this.usersRepository.query("DELETE FROM users");
  }
}
