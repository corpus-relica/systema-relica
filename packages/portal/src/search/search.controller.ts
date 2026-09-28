import {
  BadRequestException,
  Controller,
  Get,
  Query,
  UseInterceptors,
} from "@nestjs/common";
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiQuery,
} from "@nestjs/swagger";
import { SearchService } from "./search.service";
import { parseSearchFilterParam } from "./search-filter";
import { User } from "../shared/decorators/user.decorator";
import { CollectionScopeInterceptor } from "../shared/interceptors/collection-scope.interceptor";
import { AuthenticatedRequest } from "../shared/middleware/auth.middleware";

@ApiTags("Search")
@Controller()
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get("generalSearch/text")
  @ApiOperation({ summary: "Search entities by text" })
  @ApiBearerAuth()
  @ApiQuery({
    name: "searchTerm",
    description: "Text to search for",
    required: true,
  })
  @ApiQuery({
    name: "collectionUID",
    description: "Collection UID to search within",
    required: false,
  })
  @ApiQuery({
    name: "page",
    description: "Page number for pagination",
    required: false,
  })
  @ApiQuery({
    name: "pageSize",
    description: "Number of results per page",
    required: false,
  })
  @ApiQuery({
    name: "filter",
    description:
      'Restrict to a kind: { type: "constraint" (the kind and its subtypes) | "individuals-of" (their individuals), uid }',
    required: false,
  })
  @ApiResponse({
    status: 200,
    description: "Search results retrieved successfully",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async searchText(
    @User() user: AuthenticatedRequest["user"],
    @Query("searchTerm") searchTerm: string,
    @Query("collectionUID") collectionUID?: number | string,
    @Query("page") page?: number | string,
    @Query("pageSize") pageSize?: number | string,
    @Query("filter") searchFilter?: unknown,
  ) {
    try {
      if (!searchTerm) {
        throw new BadRequestException("query parameter is required");
      }
      const filter = parseSearchFilterParam(searchFilter);

      const visibleCollections = (user?.visibleCollections || [])
        .map((uid) => Number(uid))
        .filter((uid) => Number.isFinite(uid));
      const requestedCollectionUid =
        collectionUID !== undefined ? Number(collectionUID) : null;
      const scopedCollectionUid =
        requestedCollectionUid != null &&
        Number.isFinite(requestedCollectionUid) &&
        visibleCollections.includes(requestedCollectionUid)
          ? requestedCollectionUid
          : undefined;

      const pageSizeNum = pageSize !== undefined ? Number(pageSize) : NaN;
      const pageNum = page !== undefined ? Number(page) : NaN;
      const limitNum =
        Number.isFinite(pageSizeNum) && pageSizeNum > 0 ? pageSizeNum : 10;
      const safePageNum = Number.isFinite(pageNum) && pageNum > 0 ? pageNum : 1;

      const results = await this.searchService.searchText(
        searchTerm,
        visibleCollections,
        scopedCollectionUid,
        limitNum,
        safePageNum,
        filter,
      );
      return results;
    } catch (error) {
      return {
        success: false,
        error: error.message || "Failed to perform text search",
      };
    }
  }

  @Get("generalSearch/uid")
  @ApiOperation({ summary: "Search entities by UID" })
  @ApiBearerAuth()
  @ApiQuery({ name: "uid", description: "UID to search for", required: true })
  @ApiResponse({ status: 200, description: "Entity found successfully" })
  @UseInterceptors(CollectionScopeInterceptor)
  async searchByUid(
    @User() user: AuthenticatedRequest["user"],
    @Query("uid") uid: string,
  ) {
    try {
      if (!uid) {
        throw new BadRequestException("uid parameter is required");
      }

      const visibleCollections = (user?.visibleCollections || [])
        .map((collectionUid) => Number(collectionUid))
        .filter((collectionUid) => Number.isFinite(collectionUid));

      const entity = await this.searchService.searchUid(uid, visibleCollections);

      return {
        success: true,
        entity,
      };
    } catch (error) {
      return {
        success: false,
        error: error.message || "Entity not found",
      };
    }
  }
}
