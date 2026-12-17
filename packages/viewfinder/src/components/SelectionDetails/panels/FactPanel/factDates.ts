import type { Fact } from "@relica/types";

type FactDates = Pick<Fact, "created_at" | "updated_at" | "latest_update">;

/**
 * FactPanel's two date rows (#1451). "Created" is when Relica recorded the
 * fact, `created_at` (Gellish column 22), never `effective_from`, which is
 * when the fact became true and is usually not stated. "Last Modified" is
 * the date of latest change (`latest_update`, column 10), else the row's
 * own last update. "Unknown" only when the fact carries neither.
 */
export function factDates(fact: FactDates) {
  return [
    {
      key: "Created",
      value: fact.created_at || "Unknown",
      type: "text" as const,
    },
    {
      key: "Last Modified",
      value: fact.latest_update || fact.updated_at || "Unknown",
      type: "text" as const,
    },
  ];
}
