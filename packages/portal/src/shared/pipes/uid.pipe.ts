import {
  ArgumentMetadata,
  BadRequestException,
  Injectable,
  PipeTransform,
} from "@nestjs/common";
import { isUid, type Uid } from "@relica/types";

/**
 * UIDs in route params, query strings and bodies (#32). A UID is text:
 * digits ("730000") or a `#` number ("#34E-1", MDR-003). These pipes check
 * the shape and hand the text on unchanged: no `Number()`, no `parseInt`,
 * no trimming. `isNaN("#34E-1")` is true and `Number("#34E-1")` is NaN, so
 * any conversion would turn a valid UID into a wrong answer.
 *
 * Express has already decoded the path, so `/model/%2334E-1` arrives as
 * `#34E-1` (a `#` itself would start the URL's fragment, so clients send
 * `%23`).
 */

/** What a malformed UID is told, naming the field. */
export const uidRefusalMessage = (name: string): string =>
  `${name} must be a UID: digits ("730000") or # and a number ("#34E-1")`;

/** What a missing UID is told. */
export const uidRequiredMessage = (name: string): string =>
  `${name} is required`;

const nameOf = (metadata?: ArgumentMetadata): string =>
  metadata?.data ? String(metadata.data) : "uid";

const absent = (value: unknown): boolean =>
  value === undefined || value === null || value === "";

/**
 * Read one UID for `name`, or throw a 400. `required` false lets an absent
 * value through as undefined.
 */
export function readUid(
  name: string,
  value: unknown,
  required = true,
): Uid | undefined {
  if (absent(value)) {
    if (!required) return undefined;
    throw new BadRequestException(uidRequiredMessage(name));
  }
  if (!isUid(value)) throw new BadRequestException(uidRefusalMessage(name));
  return value;
}

/**
 * Read a list of UIDs: `a,b,c`, a JSON array of UID strings, or (from a
 * repeated query key or a body) an array. A JSON number inside the list is
 * refused, never read as its digits.
 */
export function readUidList(name: string, value: unknown): Uid[] {
  if (absent(value)) throw new BadRequestException(uidRequiredMessage(name));
  let items: unknown[];
  if (Array.isArray(value)) {
    items = value;
  } else if (typeof value === "string" && value.trim().startsWith("[")) {
    try {
      const parsed = JSON.parse(value);
      if (!Array.isArray(parsed)) throw new Error("not an array");
      items = parsed;
    } catch {
      throw new BadRequestException(
        `${name} must be a list of UIDs: a,b,c or a JSON array of strings`,
      );
    }
  } else if (typeof value === "string") {
    items = value.split(",");
  } else {
    throw new BadRequestException(uidRefusalMessage(name));
  }
  if (items.length === 0) {
    throw new BadRequestException(uidRequiredMessage(name));
  }
  for (const item of items) {
    if (!isUid(item)) throw new BadRequestException(uidRefusalMessage(name));
  }
  return items as Uid[];
}

/** A required UID: `@Param("uid", UidPipe) uid: Uid`. */
@Injectable()
export class UidPipe implements PipeTransform<unknown, Uid> {
  transform(value: unknown, metadata?: ArgumentMetadata): Uid {
    return readUid(nameOf(metadata), value) as Uid;
  }
}

/** An optional UID: absent passes as undefined, malformed is still a 400. */
@Injectable()
export class OptionalUidPipe
  implements PipeTransform<unknown, Uid | undefined>
{
  transform(value: unknown, metadata?: ArgumentMetadata): Uid | undefined {
    return readUid(nameOf(metadata), value, false);
  }
}

/** A required, non-empty list of UIDs (see `readUidList`). */
@Injectable()
export class UidListPipe implements PipeTransform<unknown, Uid[]> {
  transform(value: unknown, metadata?: ArgumentMetadata): Uid[] {
    return readUidList(nameOf(metadata), value);
  }
}
