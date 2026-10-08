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

  // Collections this user owns (#1288): their default and any they created.
  // Only Portal's internal calls change it (CollectionOwnersController); the
  // user-settings PUT never takes it. Nothing in the schema stops two users
  // listing one collection, so UserSettingsService.addOwnedCollection checks.
  @Column({ type: "integer", array: true, default: () => "'{}'" })
  owned_collection_ids: number[];

  @Column({ type: "uuid", nullable: false })
  active_environment_id: string;

  @CreateDateColumn({ type: "timestamp" })
  created_at: Date;

  @UpdateDateColumn({ type: "timestamp" })
  updated_at: Date;
}
