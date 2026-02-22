import {
  Entity,
  PrimaryColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from "typeorm";
import { Fact as IFact } from "@relica/types";

/**
 * Entity model for Gellish facts (relationships)
 * Note: Does not implement IFact directly due to BigInt/string conversion
 * Use toFact() and fromFact() methods for conversion
 */
@Entity("facts")
@Index(["lh_object_uid"])
@Index(["rh_object_uid"])
@Index(["rel_type_uid"])
@Index(["collection_uid"])
@Index(["language_uid"])
@Index(["approval_status"])
@Index(["lh_object_uid", "rel_type_uid", "rh_object_uid"]) // Composite index
@Index(["collection_uid", "rel_type_uid"]) // Composite index
export class FactEntity {
  @PrimaryColumn({ type: "bigint" })
  fact_uid: string; // BigInt stored as string

  @Column({ type: "int", nullable: true })
  sequence?: number;

  @Column({ type: "bigint", nullable: true })
  language_uid?: string;

  @Column({ type: "varchar", length: 100, nullable: true })
  language?: string;

  @Column({ type: "bigint", nullable: true })
  lh_context_uid?: string;

  @Column({ type: "varchar", length: 500, nullable: true })
  lh_context_name?: string;

  @Column({ type: "bigint" })
  lh_object_uid: string;

  @Column({ type: "varchar", length: 50, nullable: true })
  lh_cardinalities?: string;

  @Column({ type: "varchar", length: 500, nullable: true })
  lh_object_name?: string;

  @Column({ type: "bigint", nullable: true })
  lh_role_uid?: string;

  @Column({ type: "varchar", length: 500, nullable: true })
  lh_role_name?: string;

  @Column({ type: "bigint" })
  rel_type_uid: string;

  @Column({ type: "varchar", length: 500, nullable: true })
  rel_type_name?: string;

  @Column({ type: "bigint" })
  rh_object_uid: string;

  @Column({ type: "varchar", length: 50, nullable: true })
  rh_cardinalities?: string;

  @Column({ type: "varchar", length: 500, nullable: true })
  rh_object_name?: string;

  @Column({ type: "bigint", nullable: true })
  rh_role_uid?: string;

  @Column({ type: "varchar", length: 500, nullable: true })
  rh_role_name?: string;

  @Column({ type: "text", nullable: true })
  partial_definition?: string;

  @Column({ type: "text", nullable: true })
  full_definition?: string;

  @Column({ type: "bigint", nullable: true })
  uom_uid?: string;

  @Column({ type: "varchar", length: 100, nullable: true })
  uom_name?: string;

  @Column({ type: "text", nullable: true })
  remarks?: string;

  @Column({ type: "varchar", length: 50, nullable: true })
  approval_status?: string;

  @Column({ type: "bigint", nullable: true })
  successor_uid?: string;

  @Column({ type: "varchar", length: 100, nullable: true })
  effective_from?: string;

  @Column({ type: "varchar", length: 100, nullable: true })
  latest_update?: string;

  @Column({ type: "varchar", length: 255, nullable: true })
  author?: string;

  @Column({ type: "varchar", length: 500, nullable: true })
  reference?: string;

  @Column({ type: "bigint", nullable: true })
  collection_uid?: string;

  @Column({ type: "varchar", length: 500, nullable: true })
  collection_name?: string;

  @Column({ type: "bigint", nullable: true })
  validity_context_uid?: string;

  @Column({ type: "varchar", length: 500, nullable: true })
  validity_context_name?: string;

  @Column({ type: "varchar", length: 500, nullable: true })
  intention?: string;

  @CreateDateColumn({ type: "timestamp" })
  created_at: Date;

  @UpdateDateColumn({ type: "timestamp" })
  updated_at: Date;

  /**
   * Convert entity to IFact interface format
   * Converts string BigInts back to numbers for compatibility
   */
  toFact(): IFact {
    return {
      fact_uid: parseInt(this.fact_uid),
      sequence: this.sequence,
      language_uid: this.language_uid ? parseInt(this.language_uid) : undefined,
      language: this.language,
      lh_context_uid: this.lh_context_uid
        ? parseInt(this.lh_context_uid)
        : undefined,
      lh_context_name: this.lh_context_name,
      lh_object_uid: parseInt(this.lh_object_uid),
      lh_cardinalities: this.lh_cardinalities,
      lh_object_name: this.lh_object_name,
      lh_role_uid: this.lh_role_uid ? parseInt(this.lh_role_uid) : undefined,
      lh_role_name: this.lh_role_name,
      rel_type_uid: parseInt(this.rel_type_uid),
      rel_type_name: this.rel_type_name,
      rh_object_uid: parseInt(this.rh_object_uid),
      rh_cardinalities: this.rh_cardinalities,
      rh_object_name: this.rh_object_name,
      rh_role_uid: this.rh_role_uid ? parseInt(this.rh_role_uid) : undefined,
      rh_role_name: this.rh_role_name,
      partial_definition: this.partial_definition,
      full_definition: this.full_definition,
      uom_uid: this.uom_uid ? parseInt(this.uom_uid) : undefined,
      uom_name: this.uom_name,
      remarks: this.remarks,
      approval_status: this.approval_status,
      successor_uid: this.successor_uid
        ? parseInt(this.successor_uid)
        : undefined,
      effective_from: this.effective_from,
      latest_update: this.latest_update,
      author: this.author,
      reference: this.reference,
      collection_uid: this.collection_uid
        ? parseInt(this.collection_uid)
        : undefined,
      collection_name: this.collection_name,
      validity_context_uid: this.validity_context_uid
        ? parseInt(this.validity_context_uid)
        : undefined,
      validity_context_name: this.validity_context_name,
      intention: this.intention,
    };
  }

  /**
   * Create FactEntity from IFact interface
   * Converts numbers to string BigInts for storage
   */
  static fromFact(fact: IFact): FactEntity {
    const entity = new FactEntity();
    entity.fact_uid = fact.fact_uid.toString();
    entity.sequence = fact.sequence;
    entity.language_uid = fact.language_uid?.toString();
    entity.language = fact.language;
    entity.lh_context_uid = fact.lh_context_uid?.toString();
    entity.lh_context_name = fact.lh_context_name;
    entity.lh_object_uid = fact.lh_object_uid.toString();
    entity.lh_cardinalities = fact.lh_cardinalities;
    entity.lh_object_name = fact.lh_object_name;
    entity.lh_role_uid = fact.lh_role_uid?.toString();
    entity.lh_role_name = fact.lh_role_name;
    entity.rel_type_uid = fact.rel_type_uid.toString();
    entity.rel_type_name = fact.rel_type_name;
    entity.rh_object_uid = fact.rh_object_uid.toString();
    entity.rh_cardinalities = fact.rh_cardinalities;
    entity.rh_object_name = fact.rh_object_name;
    entity.rh_role_uid = fact.rh_role_uid?.toString();
    entity.rh_role_name = fact.rh_role_name;
    entity.partial_definition = fact.partial_definition;
    entity.full_definition = fact.full_definition;
    entity.uom_uid = fact.uom_uid?.toString();
    entity.uom_name = fact.uom_name;
    entity.remarks = fact.remarks;
    entity.approval_status = fact.approval_status;
    entity.successor_uid = fact.successor_uid?.toString();
    entity.effective_from = fact.effective_from;
    entity.latest_update = fact.latest_update;
    entity.author = fact.author;
    entity.reference = fact.reference;
    entity.collection_uid = fact.collection_uid?.toString();
    entity.collection_name = fact.collection_name;
    entity.validity_context_uid = fact.validity_context_uid?.toString();
    entity.validity_context_name = fact.validity_context_name;
    entity.intention = fact.intention;
    return entity;
  }
}
