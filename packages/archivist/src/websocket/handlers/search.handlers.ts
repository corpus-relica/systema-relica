import { Injectable } from '@nestjs/common';
import { Socket } from 'socket.io';
import { SearchService } from '../../search/search.service';
import { SearchMessage } from '@relica/websocket-contracts';

@Injectable()
export class SearchHandlers {
  constructor(private readonly searchService: SearchService) {}

  async handleGeneralSearch(
    data: SearchMessage & { visibleCollections?: number[] },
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

  async handleIndividualSearch(
    data: SearchMessage & { visibleCollections?: number[] },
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
    data: SearchMessage & { visibleCollections?: number[] },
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
    data: SearchMessage & { visibleCollections?: number[] },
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
    data: { uid: number; visibleCollections?: number[] },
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
