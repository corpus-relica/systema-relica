import type { AxiosInstance } from "axios";
import {
  EntitiesMetadataInputSchema,
  EntitiesMetadataResultSchema,
} from "@relica/websocket-contracts";
import type { ResolveEntities } from "@relica/3d-graph-ui";

/** Use the host's authenticated transport; metadata reads never load environment facts. */
export const createEntityMetadataResolver =
  (client: Pick<AxiosInstance, "post">): ResolveEntities =>
  async (uids) => {
    const input = EntitiesMetadataInputSchema.parse({ uids });
    const response = await client.post("/retrieveEntities/metadata", input, {
      timeout: 10000,
    });
    return EntitiesMetadataResultSchema.parse(response.data).entities;
  };
