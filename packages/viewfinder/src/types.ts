export type Concept = {
  uid: number;
  descendants: Array<number>;
};

export interface ChatMessage {
  role: "function" | "system" | "user" | "assistant";
  content: string;
}
