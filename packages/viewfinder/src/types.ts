import type { Uid } from "@relica/types";
export type Concept = {
  uid: Uid;
  descendants: Array<Uid>;
};

export interface ChatMessage {
  role: "function" | "system" | "user" | "assistant";
  content: string;
}
