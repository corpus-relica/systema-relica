import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { User } from "../entities/user.entity";
import { AccessToken } from "../entities/access-token.entity";
import { RefreshToken } from "../entities/refresh-token.entity";
import { UserSettings } from "../entities/user-settings.entity";
import * as bcrypt from "bcrypt";
import { randomBytes } from "crypto";

export const PASSWORD_HASH_ROUNDS = 12;

@Injectable()
export class UsersService {
  readonly dummyHash: Promise<string> = bcrypt.hash(
    randomBytes(16).toString("hex"),
    PASSWORD_HASH_ROUNDS,
  );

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

  async findByUsername(username: string): Promise<User | undefined> {
    return this.usersRepository.findOne({
      where: { username },
    });
  }

  async findById(id: number): Promise<User | undefined> {
    return this.usersRepository.findOne({
      where: { id },
    });
  }

  async findAll(): Promise<Omit<User, "password_hash">[]> {
    const users = await this.usersRepository.find({
      select: [
        "id",
        "username",
        "email",
        "first_name",
        "last_name",
        "created_at",
        "updated_at",
        "last_login",
        "is_active",
        "is_admin",
      ],
    });
    return users;
  }

  async count(): Promise<number> {
    return this.usersRepository.count();
  }

  async create(userData: {
    email: string;
    username: string;
    password: string;
    first_name: string;
    last_name: string;
    is_admin?: boolean;
  }): Promise<User> {
    const password_hash = await bcrypt.hash(
      userData.password,
      PASSWORD_HASH_ROUNDS,
    );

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

  async delete(id: number): Promise<void> {
    await this.usersRepository.manager.transaction(async (manager) => {
      await manager.delete(UserSettings, { user_id: id });
      await manager.delete(AccessToken, { userId: id });
      await manager.delete(RefreshToken, { userId: id });
      await manager.delete(User, { id });
    });
  }

  async verifyPassword(password: string, hash: string): Promise<boolean> {
    return bcrypt.compare(password, hash);
  }
}
