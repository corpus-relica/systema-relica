import { Injectable } from "@nestjs/common";
import { Socket } from "socket.io";
import { SearchService } from "../../search/search.service";
import { ResolveService } from "../../resolve/resolve.service";
import { PlacementService } from "../../placement/placement.service";
import {
  HybridSearchMessageSchema,
  ResolveMessageSchema,
  SearchMessage,
  SuggestSupertypeMessageSchema,
} from "@relica/websocket-contracts";
import { Uid } from "@relica/types";

const payloadIssues = (issues: { path: PropertyKey[]; message: string }[]) =>
  issues
    .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("; ");

@Injectable()
export class SearchHandlers {
  constructor(
    private readonly searchService: SearchService,
    private readonly resolveService: ResolveService,
    private readonly placementService: PlacementService,
  ) {}

  /**
   * search:suggest-supertype (#1427): which existing kinds each new concept is
   * a kind of. The payload carries the caller's collections (Portal fills them
   * from the session); a malformed one is refused.
   */
  async handleSuggestSupertype(data: unknown, client: Socket) {
    const parsed = SuggestSupertypeMessageSchema.safeParse(data);
    if (!parsed.success) {
      throw new Error(
        `Invalid search:suggest-supertype payload: ${payloadIssues(parsed.error.issues)}`,
      );
    }
    const { visibleCollections, ...input } = parsed.data;
    return await this.placementService.suggest(input, visibleCollections);
  }

  /**
   * search:resolve (#1309): which existing thing each mention means. The
   * payload carries the caller's collections (Portal fills them from the
   * session); a malformed one is refused, and so is a hidden `under` or
   * related UID.
   */
  async handleResolve(data: unknown, client: Socket) {
    const parsed = ResolveMessageSchema.safeParse(data);
    if (!parsed.success) {
      throw new Error(
        `Invalid search:resolve payload: ${payloadIssues(parsed.error.issues)}`,
      );
    }
    const { visibleCollections, ...input } = parsed.data;
    return await this.resolveService.resolve(input, visibleCollections);
  }

  async handleGeneralSearch(
    data: SearchMessage & { visibleCollections?: Uid[] },
    client: Socket,
  ) {
    return await this.searchService.searchGeneral(
      data.searchTerm,
      data.collectionUID || null,
      data.page || 1,
      data.pageSize || 20,
      data.filter || null,
      false, // exactMatch
      data.visibleCollections,
    );
  }

  /**
   * search:hybrid (#959). The payload must carry the caller's collections
   * (Portal fills them from the session); a malformed one is refused.
   */
  async handleHybridSearch(data: unknown, client: Socket) {
    const parsed = HybridSearchMessageSchema.safeParse(data);
    if (!parsed.success) {
      throw new Error(
        `Invalid search:hybrid payload: ${parsed.error.issues
          .map(
            (issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`,
          )
          .join("; ")}`,
      );
    }
    const { visibleCollections, ...input } = parsed.data;
    return await this.searchService.searchHybrid(input, visibleCollections);
  }

  async handleIndividualSearch(
    data: SearchMessage & { visibleCollections?: Uid[] },
    client: Socket,
  ) {
    return await this.searchService.searchIndividuals(
      data.searchTerm,
      data.collectionUID || null,
      data.page || 1,
      data.pageSize || 20,
      data.visibleCollections,
    );
  }

  async handleKindSearch(
    data: SearchMessage & { visibleCollections?: Uid[] },
    client: Socket,
  ) {
    return await this.searchService.searchKinds(
      data.searchTerm,
      data.collectionUID || null,
      data.page || 1,
      data.pageSize || 20,
      data.visibleCollections,
    );
  }

  async handleExecuteSearch(
    data: SearchMessage & { visibleCollections?: Uid[] },
    client: Socket,
  ) {
    // Generic search - defaults to general search
    return await this.searchService.searchGeneral(
      data.searchTerm,
      data.collectionUID || null,
      data.page || 1,
      data.pageSize || 20,
      data.filter || null,
      false, // exactMatch
      data.visibleCollections,
    );
  }

  async handleUidSearch(
    data: { uid: Uid; visibleCollections?: Uid[] },
    client: Socket,
  ) {
    return await this.searchService.searchGeneralByUID(
      data.uid,
      null, // collectionUID
      1, // page
      20, // pageSize
      null, // filter
      data.visibleCollections,
    );
  }
}
