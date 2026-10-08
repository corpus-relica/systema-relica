import {
  Injectable,
  NestMiddleware,
  UnauthorizedException,
} from "@nestjs/common";
import { Request, Response, NextFunction } from "express";
import { ShutterRestClientService } from "../services/shutter-rest-client.service";

export interface AuthenticatedRequest extends Request {
  user?: {
    userId: string;
    /** The token's username claim; stamped as the author of facts (#1102). */
    username?: string;
    email: string;
    jwt: string;
    isAdmin?: boolean;
    visibleCollections?: number[];
    defaultCollectionId?: number | null;
    /** Collections the user owns, default included (#1288); interceptor-set. */
    ownedCollections?: number[];
    personUid?: number | null;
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
        visibleCollections: Array.isArray(
          validationResult.user.visibleCollections,
        )
          ? validationResult.user.visibleCollections
          : [],
        defaultCollectionId: validationResult.user.defaultCollectionId ?? null,
        personUid: validationResult.user.personUid ?? null,
      };

      next();
    } catch (error) {
      throw new UnauthorizedException(
        error.message || "Invalid authentication token",
      );
    }
  }
}
