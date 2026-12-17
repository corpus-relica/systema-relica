import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  OneToOne,
  JoinColumn,
} from "typeorm";
import type { Uid } from "@relica/types";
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

  // The three UID columns are text with collation "C" (#29), like every
  // UID column of the graph: UIDs compare by character, and two UID columns
  // with different collations can't be compared at all. db/init.sql declares
  // the same three; TypeORM's synchronize makes them where they are missing.
  // synchronize changes a column's TYPE by dropping the column and adding it
  // again, empty, so Shutter refuses to start on a database that still holds
  // these as whole numbers (database/text-uid-columns.ts).
  @Column({ type: "text", collation: "C", nullable: true })
  default_collection_id: Uid | null;

  // Graph individual (⊂ person 990010) representing the human behind this
  // account; minted at signup, nullable for pre-existing/guest accounts.
  @Column({ type: "text", collation: "C", nullable: true })
  person_uid: Uid | null;

  // Collections this user owns (#1288): their default and any they created.
  // Only Portal's internal calls change it (CollectionOwnersController); the
  // user-settings PUT never takes it. Nothing in the schema stops two users
  // listing one collection, so UserSettingsService.addOwnedCollection checks.
  @Column({
    type: "text",
    array: true,
    collation: "C",
    default: () => "'{}'",
  })
  owned_collection_ids: Uid[];

  @Column({ type: "uuid", nullable: false })
  active_environment_id: string;

  @CreateDateColumn({ type: "timestamp" })
  created_at: Date;

  @UpdateDateColumn({ type: "timestamp" })
  updated_at: Date;
}
