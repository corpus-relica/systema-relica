import { ValidateBy, ValidationOptions, buildMessage } from "class-validator";
import { isUid } from "@relica/types";

/**
 * A DTO field that is a UID (#32): digits ("730000") or a `#` number
 * ("#34E-1"), as text. Use `{ each: true }` for a list. Portal's global
 * ValidationPipe doesn't transform, so the text reaches the handler as sent.
 */
export function IsUid(options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: "isUid",
      validator: {
        validate: (value) => isUid(value),
        defaultMessage: buildMessage(
          (each) =>
            `${each}$property must be a UID: digits ("730000") or # and a number ("#34E-1")`,
          options,
        ),
      },
    },
    options,
  );
}
