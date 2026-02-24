import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { User } from "../entities/user.entity";
import * as bcrypt from "bcrypt";

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private usersRepository: Repository<User>,
  ) {}

  async findOne(username: string): Promise<User | undefined> {
    return this.usersRepository.findOne({
      where: { username },
    });
  }

  async findByEmail(email: string): Promise<User | undefined> {
    return this.usersRepository.findOne({
      where: { email },
    });
  }

  async findById(id: number): Promise<User | undefined> {
    return this.usersRepository.findOne({
      where: { id },
    });
  }

  async create(userData: {
    email: string;
    username: string;
    password: string;
    first_name: string;
    last_name: string;
    is_admin?: boolean;
  }): Promise<User> {
    const saltRounds = 12;
    const password_hash = await bcrypt.hash(userData.password, saltRounds);

    const user = this.usersRepository.create({
      ...userData,
      password_hash,
    });

    return this.usersRepository.save(user);
  }

  async update(id: number, updates: Partial<User>): Promise<User> {
    await this.usersRepository.update(id, updates);
    return this.usersRepository.findOne({ where: { id } });
  }

  async updateLastLogin(id: number): Promise<void> {
    await this.usersRepository.update(id, {
      last_login: new Date(),
    });
  }

  async verifyPassword(password: string, hash: string): Promise<boolean> {
    return bcrypt.compare(password, hash);
  }

  async createUserSettings(
    userId: number,
    activeEnvironmentId: string,
  ): Promise<void> {
    // Create user settings entry for the user with required active environment
    await this.usersRepository.query(
      `INSERT INTO user_settings (user_id, active_environment_id)
       VALUES ($1, $2)`,
      [userId, activeEnvironmentId],
    );
  }

  async clearAllUsers(): Promise<void> {
    // Clear dependent tables first to avoid foreign key constraint violations
    await this.usersRepository.query("DELETE FROM refresh_tokens");
    await this.usersRepository.query("DELETE FROM access_tokens");
    await this.usersRepository.query("DELETE FROM user_settings");
    // Use DELETE instead of TRUNCATE to properly handle foreign key constraints
    await this.usersRepository.query("DELETE FROM users");
  }

  async count(): Promise<number> {
    return this.usersRepository.count();
  }
}
