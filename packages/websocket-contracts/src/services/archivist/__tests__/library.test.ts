import {
  ADMIN_REQUIRED_MESSAGE,
  CREATE_DENIED_MESSAGE,
  DELETE_DENIED_MESSAGE,
  DeleteScopeSchema,
  isDenialMessage,
  isLibraryCollection,
  libraryReadOnlyMessage,
  namedUpdateDeniedMessage,
  UPDATE_DENIED_MESSAGE,
} from "../delete-scope";

describe("the library (#1340)", () => {
  it("is every collection setup loads from Gellish, and global facts", () => {
    expect(isLibraryCollection("1049")).toBe(true);
    expect(isLibraryCollection("586735")).toBe(true);
    expect(isLibraryCollection(null)).toBe(true);
    expect(isLibraryCollection(undefined)).toBe(true);
    expect(isLibraryCollection("999999999")).toBe(true);
    expect(isLibraryCollection("1000000000")).toBe(false);
    expect(isLibraryCollection("1000006985")).toBe(false);
  });

  it("reads the UID's shape, not its size as text (#27)", () => {
    // As text, "1000000000" < "730000": a size test would call Relica's
    // collections library and Gellish's not.
    expect(isLibraryCollection("730000")).toBe(true);
    expect(isLibraryCollection("9007199254740991")).toBe(false);
  });

  it("counts what isn't a collection UID as library", () => {
    for (const notAUid of ["x", "0", "-5", "1.5", "#5", " 1000000000", ""]) {
      expect(isLibraryCollection(notAUid)).toBe(true);
    }
    // A caller still holding a number refuses more, never less.
    expect(isLibraryCollection(1_000_000_000 as unknown as string)).toBe(true);
  });

  it("names the collection in the refusal", () => {
    expect(
      libraryReadOnlyMessage('"physical object"', {
        uid: "1049",
        name: "facts about concepts",
      }),
    ).toBe(
      '"physical object" is in the library collection "facts about concepts": methods can\'t change the library. An admin changes it with the library actions.',
    );
    expect(libraryReadOnlyMessage("Fact 7", { uid: "1049" })).toContain(
      "the library collection 1049:",
    );
    expect(libraryReadOnlyMessage("Fact 7", { uid: null })).toContain(
      "the library (a global fact):",
    );
  });

  it("keeps a named update denial recognisable as a denial", () => {
    const named = namedUpdateDeniedMessage('"car"', "Marc's Facts");
    expect(named.startsWith(UPDATE_DENIED_MESSAGE)).toBe(true);
    expect(named).toContain('"Marc\'s Facts"');
    for (const message of [
      DELETE_DENIED_MESSAGE,
      UPDATE_DENIED_MESSAGE,
      CREATE_DENIED_MESSAGE,
      ADMIN_REQUIRED_MESSAGE,
      named,
    ]) {
      expect(isDenialMessage(message)).toBe(true);
    }
    expect(
      isDenialMessage(libraryReadOnlyMessage("Fact 7", { uid: "1049" })),
    ).toBe(false);
    expect(isDenialMessage(undefined)).toBe(false);
  });

  it("carries libraryReadOnly on the caller description", () => {
    const scope = {
      visibleCollections: ["1049"],
      writableCollections: [],
      isAdmin: true,
      libraryReadOnly: true,
    };
    expect(DeleteScopeSchema.parse(scope)).toEqual(scope);
  });
});
