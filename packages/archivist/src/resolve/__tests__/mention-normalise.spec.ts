import { mentionVariants } from "../mention-normalise";

// #1309: the variants a mention's name search is tried with.
describe("mentionVariants", () => {
  it.each([
    ["TA.NK", ["TA.NK", "TANK"]],
    ["MORPHEUS.", ["MORPHEUS.", "MORPHEUS"]],
    ["Mr. Anderson", ["Mr. Anderson", "Anderson"]],
    ["the tall employee", ["the tall employee", "tall employee"]],
    ["Madison's phone", ["Madison's phone", "Madison phone"]],
    ["The Agent", ["The Agent", "Agent"]],
    ["Agent Sniith", ["Agent Sniith", "Sniith"]],
    ["Trinity", ["Trinity"]],
  ])("%s", (mention, expected) => {
    expect(mentionVariants(mention)).toEqual(expected);
  });

  it("keeps the mention itself first and repeats nothing", () => {
    const v = mentionVariants('"the One"');
    expect(v[0]).toBe("the One");
    expect(new Set(v.map((x) => x.toLowerCase())).size).toBe(v.length);
  });
});
