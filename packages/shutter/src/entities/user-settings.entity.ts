import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  OneToOne,
  JoinColumn,
} from "typeorm";
import { User } from "./user.entity";

@Entity("user_settings")
export class UserSettings {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ unique: true })
  user_id: number;

  @OneToOne(() => User, { onDelete: "CASCADE" })
  @JoinColumn({ name: "user_id" })
  user: User;

  @Column({ type: "integer", nullable: true })
  default_collection_id: number;

  // Graph individual (⊂ person 990010) representing the human behind this
  // account; minted at signup, nullable for pre-existing/guest accounts.
  // integer like default_collection_id — same UID range, same column class.
  @Column({ type: "integer", nullable: true })
  person_uid: number | null;

  @Column({ type: "uuid", nullable: false })
  active_environment_id: string;

  @CreateDateColumn({ type: "timestamp" })
  created_at: Date;

  @UpdateDateColumn({ type: "timestamp" })
  updated_at: Date;
}
