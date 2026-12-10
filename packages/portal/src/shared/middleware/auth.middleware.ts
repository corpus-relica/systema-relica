import {
  Injectable,
  NestMiddleware,
  UnauthorizedException,
} from "@nestjs/common";
import { Request, Response, NextFunction } from "express";
import { ShutterRestClientService } from "../services/shutter-rest-client.service";
import type { Uid } from "@relica/types";
import { uidOrNull, uidsOf } from "../uids";

export interface AuthenticatedRequest extends Request {
  user?: {
    userId: string;
    /** The token's username claim; stamped as the author of facts (#1102). */
    username?: string;
    email: string;
    jwt: string;
    isAdmin?: boolean;
    visibleCollections?: Uid[];
    defaultCollectionId?: Uid | null;
    /** Collections the user owns, default included (#1288); interceptor-set. */
    ownedCollections?: Uid[];
    personUid?: Uid | null;
  };
}

@Injectable()
export class AuthMiddleware implements NestMiddleware {
  constructor(private readonly shutterClient: ShutterRestClientService) {}

  async use(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const authHeader = req.headers.authorization;

      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        throw new UnauthorizedException(
          "Missing or invalid authorization header",
        );
      }

      const jwt = authHeader.substring(7);

      // Validate JWT with Shutter service
      const validationResult = await this.shutterClient.validateToken(jwt);

      if (!validationResult.valid || !validationResult.user) {
        throw new UnauthorizedException("Invalid token");
      }

      // Attach user info to request
      req.user = {
        userId: validationResult.user.userId,
        username: validationResult.user.username || undefined,
        email: validationResult.user.email || "",
        jwt: jwt,
        isAdmin: validationResult.user.admin || false,
        // A token's scope claims are kept only as UID text (#32): one
        // minted before the move holds numbers, which Archivist would match
        // against nothing. Scoped routes re-read the scope anyway
        // (CollectionScopeInterceptor).
        visibleCollections: uidsOf(
          Array.isArray(validationResult.user.visibleCollections)
            ? validationResult.user.visibleCollections
            : [],
        ),
        defaultCollectionId: uidOrNull(
          validationResult.user.defaultCollectionId,
        ),
        personUid: uidOrNull(validationResult.user.personUid),
      };

      next();
    } catch (error) {
      throw new UnauthorizedException(
        error.message || "Invalid authentication token",
      );
    }
  }
}
