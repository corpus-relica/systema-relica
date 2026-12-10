import type { Uid } from "@relica/types";

/**
 * A UID as it goes into a URL path or a hash route's query (#33).
 *
 * A `#` number's `#` starts the fragment, so `/model/kind/#34E-1` leaves the
 * browser as `/model/kind/` and nothing fails. Portal decodes the param
 * (`/model/kind/%2334E-1` reaches it as `#34E-1`); a digit UID is unchanged.
 */
export const pathUid = (uid: Uid): string => encodeURIComponent(uid);
