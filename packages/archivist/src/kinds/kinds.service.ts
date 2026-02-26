import { Injectable, Logger } from '@nestjs/common';
import { GraphServicePg } from '../graph/graph.service.pg';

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
  ) {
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
      WHERE rel_type_uid IN (1146, 1726)
      ${orderByClause}
      LIMIT $1 OFFSET $2
    `;

    const result = await this.graphService.execQuery(query, [pageSize, skip]);

    // Count total kinds
    const countQuery = `
      SELECT COUNT(*) as total FROM facts
      WHERE rel_type_uid IN (1146, 1726)
    `;

    const totalResult = await this.graphService.execQuery(countQuery, []);
    const total = totalResult[0]?.total || 0;

    // Transform results to standard format
    const transformedResult = result.map((item) => {
      // Remove uom_uid for backward compatibility
      const { uom_uid, ...itemWithoutUomUid } = item;

      // Convert null uom_name to empty string
      if (itemWithoutUomUid.uom_name === null) {
        itemWithoutUomUid.uom_name = '';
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
      'fact_uid',
      'lh_object_uid',
      'lh_object_name',
      'rh_object_uid',
      'rh_object_name',
      'rel_type_uid',
      'rel_type_name',
      'partial_definition',
      'full_definition',
      'latest_update',
    ];

    // Default to fact_uid if invalid field provided
    if (!allowedFields.includes(sortField)) {
      sortField = 'fact_uid';
    }

    // Validate sort order
    const order = sortOrder?.toUpperCase() === 'DESC' ? 'DESC' : 'ASC';

    return `ORDER BY ${sortField} ${order}`;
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
