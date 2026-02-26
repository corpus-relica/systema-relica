import { Module } from "@nestjs/common";
import { CoreModule } from "../../../foundation/core/core.module";

/**
 * Role Individual Module
 *
 * Stub module for consistency with four knowledge orders architecture.
 * Note: Roles are typically kinds (types) rather than individuals,
 * so this module exists primarily for architectural consistency.
 * Individual role operations may be added in the future if needed.
 */
@Module({
  imports: [CoreModule],
  providers: [
    // No individual role services currently needed
    // Roles are typically kinds that entities can play,
    // not individual instances themselves
  ],
  exports: [],
})
export class RoleIndividualModule {}
