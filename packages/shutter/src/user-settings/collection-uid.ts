import { BadRequestException } from "@nestjs/common";
import { isDigitUid, type Uid } from "@relica/types";

/**
 * A collection's UID as a caller sent it (#29): digits as text. A JSON number
 * is refused, never converted, like every UID (`uidSchema`), and a `#` number
 * is no collection.
 */
export function parseCollectionUid(value: unknown, field: string): Uid {
  if (!isDigitUid(value)) {
    throw new BadRequestException(
      `${field} must be a collection UID: digits as text, such as "1000003753"`,
    );
  }
  return value;
}
