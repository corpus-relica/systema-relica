import { pathUid } from "../pathUid";

describe("a UID in a URL path (#33)", () => {
  it("keeps a digit UID as it is", () => {
    expect(pathUid("730044")).toBe("730044");
  });

  it("encodes a # number's #, which would otherwise start the fragment", () => {
    expect(pathUid("#34E-1")).toBe("%2334E-1");
    expect(new URL(`http://x/model/kind/${pathUid("#34E-1")}`).pathname).toBe(
      "/model/kind/%2334E-1",
    );
    // What the bare UID would have sent:
    expect(new URL("http://x/model/kind/#34E-1").pathname).toBe("/model/kind/");
  });
});
