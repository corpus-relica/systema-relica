import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  UseInterceptors,
} from "@nestjs/common";
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiBody,
  ApiQuery,
} from "@nestjs/swagger";
import { SearchService } from "./search.service";
import {
  assertSearchableCollection,
  parseHybridSearchParams,
  parseResolveBody,
  parseSuggestSupertypeBody,
  parseSearchFilterParam,
} from "./search-filter";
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

  @Get("generalSearch/hybrid")
  @ApiOperation({
    summary:
      "Ranked search for things by any of their names, typos included (#959), and by meaning (#965)",
  })
  @ApiBearerAuth()
  @ApiQuery({
    name: "query",
    description: "Text to search for",
    required: true,
  })
  @ApiQuery({
    name: "filter",
    description: "As for /generalSearch/text",
    required: false,
  })
  @ApiQuery({
    name: "valuesOf",
    description:
      "Search the values of this kind and its subtypes (values are left out otherwise)",
    required: false,
  })
  @ApiQuery({
    name: "collectionUID",
    description:
      "Match only names stored in this collection, one of the caller's (another is refused); definitions and parents still come from all of them (#1217)",
    required: false,
  })
  @ApiQuery({
    name: "limit",
    description: "How many hits, 1-100 (20 by default)",
    required: false,
  })
  @ApiQuery({
    name: "vectors",
    description:
      '"false": names only, no meaning matches (#965); meaning matches are on by default',
    required: false,
  })
  @ApiResponse({
    status: 200,
    description:
      '{ hits: [{ uid, name, matchedName, matchedVia, nature, category, definition, parents, score, sources }], retrieval: { vectors: "used" | "skipped" | "unavailable" } }, best first: names first, then meaning matches',
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async searchHybrid(
    @User() user: AuthenticatedRequest["user"],
    @Query("query") query?: string,
    @Query("filter") filter?: unknown,
    @Query("valuesOf") valuesOf?: string,
    @Query("limit") limit?: string,
    @Query("collectionUID") collectionUID?: string,
    @Query("vectors") vectors?: string,
  ) {
    try {
      const input = parseHybridSearchParams({
        query,
        filter,
        valuesOf,
        collectionUID,
        limit,
        vectors,
      });
      const visibleCollections = (user?.visibleCollections || [])
        .map((uid) => Number(uid))
        .filter((uid) => Number.isFinite(uid));
      // No collections, nothing to search: never an unscoped query.
      if (!visibleCollections.length)
        return { hits: [], retrieval: { vectors: "skipped" } };
      assertSearchableCollection(input, visibleCollections);
      return await this.searchService.searchHybrid(input, visibleCollections);
    } catch (error) {
      return {
        success: false,
        error: error.message || "Failed to perform hybrid search",
      };
    }
  }

  @Post("generalSearch/resolve")
  @HttpCode(200)
  @ApiOperation({
    summary:
      "Which existing thing each mention means (#1309): candidates with their evidence, judged",
    description:
      "Send the mentions of one document: each with `want` (kind | individual | value | relation | any), an optional `under` kind and an optional `context` (passage, description, related things, source, and for a relation its two `ends`). Answers a verdict per mention: matched (with `uid`, and `reading` for a relation), probably-new or ambiguous, with the candidates and their evidence cards. A hidden `under` or related UID is refused. Without a judge (NOUS down) every verdict is ambiguous.",
  })
  @ApiBearerAuth()
  @ApiBody({
    schema: {
      type: "object",
      required: ["mentions"],
      properties: { mentions: { type: "array", maxItems: 25 } },
    },
  })
  @ApiResponse({
    status: 200,
    description:
      "{ answers: [{ mention, verdict, uid?, probability?, reading?, candidates: [{ uid, name, probability?, card }], retrieval }], judge: { model, cutoff, calibrated, available, reason? } }; a failure is { success: false, error }",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async resolve(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: unknown,
  ) {
    try {
      const input = parseResolveBody(body);
      const visibleCollections = (user?.visibleCollections || [])
        .map((uid) => Number(uid))
        .filter((uid) => Number.isFinite(uid));
      return await this.searchService.resolve(input, visibleCollections);
    } catch (error) {
      return {
        success: false,
        error: error.message || "Failed to resolve",
      };
    }
  }

  @Post("generalSearch/suggest-supertype")
  @HttpCode(200)
  @ApiOperation({
    summary:
      "Which existing kinds each new concept is a kind of (#1427): candidate parents with cards, judged",
    description:
      "Send up to 10 new concepts, each with its word (`term`) and what it means (`definition`, found or drafted); `category`, `sentences` and `source` are kept for a reviewer and don't change the answer. Answers per concept a status (confident: the first candidate may be pre-selected; review; unplaced), up to 5 candidate parents best first with their cards (definitions, lineage, direct supertypes, existing subtypes), existing kinds it may already be (`existsAs`) and same-word kinds in another sense (`senseTraps`). Without a judge (NOUS down) the search's kinds come back, every status review.",
  })
  @ApiBearerAuth()
  @ApiBody({
    schema: {
      type: "object",
      required: ["concepts"],
      properties: { concepts: { type: "array", maxItems: 10 } },
    },
  })
  @ApiResponse({
    status: 200,
    description:
      "{ answers: [{ term, status, confidence?, noneProbability?, category?, candidates: [{ uid, name, probability?, isA?, card }], existsAs, senseTraps, retrieval, failed? }], judge: { model, cutoff, calibrated, available, reason? } }; a failure is { success: false, error }",
  })
  @UseInterceptors(CollectionScopeInterceptor)
  async suggestSupertype(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: unknown,
  ) {
    try {
      const input = parseSuggestSupertypeBody(body);
      const visibleCollections = (user?.visibleCollections || [])
        .map((uid) => Number(uid))
        .filter((uid) => Number.isFinite(uid));
      return await this.searchService.suggestSupertype(
        input,
        visibleCollections,
      );
    } catch (error) {
      return {
        success: false,
        error: error.message || "Failed to suggest supertypes",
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

      const entity = await this.searchService.searchUid(
        uid,
        visibleCollections,
      );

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
