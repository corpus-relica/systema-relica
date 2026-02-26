import {
  Entity,
  PrimaryColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from "typeorm";

/**
 * Entity model for Gellish entities (nodes that aren't in facts)
 * Note: Named GellishEntity to avoid confusion with TypeORM's Entity decorator
 */
@Entity("entities")
@Index(["type_uid"])
@Index(["name"])
export class GellishEntity {
  @PrimaryColumn({ type: "bigint" })
  uid: string; // BigInt stored as string for JavaScript compatibility

  @Column({ type: "varchar", length: 500 })
  name: string;

  @Column({ type: "bigint", nullable: true })
  type_uid?: string;

  @Column({ type: "varchar", length: 500, nullable: true })
  type_name?: string;

  @Column({ type: "text", nullable: true })
  definition?: string;

  @CreateDateColumn({ type: "timestamp" })
  created_at: Date;

  @UpdateDateColumn({ type: "timestamp" })
  updated_at: Date;
}
