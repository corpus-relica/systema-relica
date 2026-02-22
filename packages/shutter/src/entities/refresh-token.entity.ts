import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  CreateDateColumn,
  Index,
  JoinColumn,
} from "typeorm";
import { User } from "./user.entity";

@Entity("refresh_tokens")
@Index("idx_refresh_tokens_token_hash", ["tokenHash"], { unique: true })
@Index("idx_refresh_tokens_user_id", ["userId"])
export class RefreshToken {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => User, { nullable: false, onDelete: "CASCADE" })
  @JoinColumn({ name: "user_id" })
  user: User;

  @Column({ name: "user_id" })
  userId: number;

  @Column({ name: "token_hash", type: "varchar", length: 255, unique: true })
  tokenHash: string;

  @Column({ name: "expires_at", type: "timestamp" })
  expiresAt: Date;

  @CreateDateColumn({ name: "created_at" })
  createdAt: Date;

  @Column({ name: "revoked_at", type: "timestamp", nullable: true })
  revokedAt: Date | null;

  @Column({
    name: "replaced_by_token_hash",
    type: "varchar",
    length: 255,
    nullable: true,
  })
  replacedByTokenHash: string | null;
}
