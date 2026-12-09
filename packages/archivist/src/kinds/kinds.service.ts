import { Injectable, Logger } from "@nestjs/common";
import { GraphServicePg } from "../graph/graph.service.pg";
import { byFactUid, byUid } from "../graph/uid-order";
import { Uid } from "@relica/types";

/**
 * PostgreSQL implementation of KindsService
 * Provides paginated list operations for kinds (specialization facts)
 */
@Injectable()
export class KindsService {
  private readonly logger = new Logger(KindsService.name);

  constructor(private readonly graphService: GraphServicePg) {}

  async getList(
    sortField: string,
    sortOrder: string,
    skip: number,
    pageSize: number,
    visibleCollections: Uid[] | null = null,
  ) {
    if (visibleCollections !== null && visibleCollections.length === 0)
      return { data: [], total: 0 };

    // Build dynamic ORDER BY clause based on sortField and sortOrder
    const orderByClause = this.buildOrderByClause(sortField, sortOrder);

    // Query for paginated kinds (specialization facts: 1146 and 1726)
    // Select only the essential fields
    const query = `
      SELECT
        fact_uid,
        lh_object_uid,
        lh_object_name,
        rel_type_uid,
        rel_type_name,
        rh_object_uid,
        rh_object_name,
        collection_uid,
        collection_name,
        partial_definition,
        full_definition,
        uom_uid,
        uom_name
      FROM facts
      WHERE rel_type_uid IN ('1146', '1726')
      AND ($3::text[] IS NULL OR collection_uid = ANY($3::text[]) OR collection_uid IS NULL)
      ${orderByClause}
      LIMIT $1 OFFSET $2
    `;

    const result = await this.graphService.execQuery(query, [
      pageSize,
      skip,
      visibleCollections,
    ]);

    // Count total kinds
    const countQuery = `
      SELECT COUNT(*)::int as total FROM facts
      WHERE rel_type_uid IN ('1146', '1726')
      AND ($1::text[] IS NULL OR collection_uid = ANY($1::text[]) OR collection_uid IS NULL)
    `;

    const totalResult = await this.graphService.execQuery(countQuery, [
      visibleCollections,
    ]);
    const total = totalResult[0]?.total || 0;

    // Transform results to standard format
    const transformedResult = result.map((item) => {
      // Remove uom_uid for backward compatibility
      const { uom_uid, ...itemWithoutUomUid } = item;

      // Convert null uom_name to empty string
      if (itemWithoutUomUid.uom_name === null) {
        itemWithoutUomUid.uom_name = "";
      }

      // Add id field for compatibility
      return {
        ...itemWithoutUomUid,
        id: item.fact_uid,
      };
    });

    return {
      data: transformedResult,
      total: Number(total),
    };
  }

  /**
   * Build ORDER BY clause with proper SQL injection protection
   */
  private buildOrderByClause(sortField: string, sortOrder: string): string {
    // Whitelist allowed sort fields to prevent SQL injection
    const allowedFields = [
      "fact_uid",
      "lh_object_uid",
      "lh_object_name",
      "rh_object_uid",
      "rh_object_name",
      "rel_type_uid",
      "rel_type_name",
      "partial_definition",
      "full_definition",
      "latest_update",
    ];

    // Default to fact_uid if invalid field provided
    if (!allowedFields.includes(sortField)) {
      sortField = "fact_uid";
    }

    // Validate sort order
    const order = sortOrder?.toUpperCase() === "DESC" ? "DESC" : "ASC";

    // latest_update is a timestamptz since migration 036 (#1453): undated
    // rows sort last either way
    const nulls = sortField === "latest_update" ? " NULLS LAST" : "";
    // UID columns are text: order them as UIDs ('999' before '1000'), not as text
    const descending = order === "DESC";
    if (sortField === "fact_uid" || sortField === "rel_type_uid") {
      return `ORDER BY ${byFactUid(sortField, descending)}`;
    }
    if (sortField === "lh_object_uid" || sortField === "rh_object_uid") {
      return `ORDER BY ${byUid(sortField, descending)}`;
    }
    return `ORDER BY ${sortField} ${order}${nulls}`;
  }

  async getOne(id: number) {
    // Stub method - not implemented in original
    return {};
  }

  async getMany(data: any) {
    // Stub method - not implemented in original
  }

  async getManyReference(data: any) {
    // Stub method - not implemented in original
  }

  async create(data: any) {
    // Stub method - not implemented in original
  }

  async update(data: any) {
    // Stub method - not implemented in original
  }

  async updateMany(data: any) {
    // Stub method - not implemented in original
  }

  async remove(id: number) {
    // Stub method - not implemented in original
  }

  async removeMany(data: any) {
    // Stub method - not implemented in original
  }
}
