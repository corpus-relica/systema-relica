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

@Entity("access_tokens")
@Index("idx_access_tokens_token_hash", ["tokenHash"])
export class AccessToken {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => User, { nullable: false, onDelete: "CASCADE" })
  @JoinColumn({ name: "user_id" })
  user: User;

  @Column({ name: "user_id" })
  userId: number;

  @Column({ name: "token_hash", type: "varchar", length: 255, unique: true })
  tokenHash: string;

  @Column({ type: "varchar", length: 255 })
  name: string;

  @CreateDateColumn({ name: "created_at" })
  createdAt: Date;

  @Column({ name: "is_active", type: "boolean", default: true })
  isActive: boolean;
}
