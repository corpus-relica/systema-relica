import { BadRequestException } from "@nestjs/common";
import { validate } from "class-validator";
import {
  OptionalUidPipe,
  UidListPipe,
  UidPipe,
  readUid,
  readUidList,
} from "./uid.pipe";
import { IsUid } from "./is-uid.decorator";

const meta = (data: string) => ({ type: "param" as const, data });

const refusal = (fn: () => unknown): string => {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    return (error as BadRequestException).message;
  }
  throw new Error("expected a refusal");
};

describe("UidPipe (#32)", () => {
  const pipe = new UidPipe();

  it.each(["730000", "1", "#34E-1", "#340E-2", "#0", "#-7"])(
    "passes %s through unchanged",
    (uid) => {
      expect(pipe.transform(uid, meta("uid"))).toBe(uid);
    },
  );

  it.each([
    ["0", "zero is no UID"],
    ["007", "a leading zero"],
    ["-1", "a negative digit UID"],
    ["1.5", "a decimal without #"],
    ["car", "a name"],
    ["#007", "a # number not in its canonical form"],
    ["#1E+6", "Gellish's E+ form"],
    [" 730000", "padding"],
    [730000, "a JSON number"],
  ] as [unknown, string][])("refuses %p (%s), naming the field", (value) => {
    expect(refusal(() => pipe.transform(value, meta("rootUid")))).toBe(
      'rootUid must be a UID: digits ("730000") or # and a number ("#34E-1")',
    );
  });

  it.each([undefined, null, ""])("refuses a missing value (%p)", (value) => {
    expect(refusal(() => pipe.transform(value, meta("uid")))).toBe(
      "uid is required",
    );
  });

  it("never converts: isNaN('#34E-1') would have refused a valid UID", () => {
    expect(isNaN("#34E-1" as any)).toBe(true);
    expect(pipe.transform("#34E-1", meta("uid"))).toBe("#34E-1");
  });
});

describe("OptionalUidPipe (#32)", () => {
  const pipe = new OptionalUidPipe();

  it.each([undefined, null, ""])("lets %p through as undefined", (value) => {
    expect(pipe.transform(value, meta("collectionUID"))).toBeUndefined();
  });

  it("still refuses a malformed value", () => {
    expect(refusal(() => pipe.transform("44.0", meta("collectionUID")))).toBe(
      'collectionUID must be a UID: digits ("730000") or # and a number ("#34E-1")',
    );
  });

  it("passes a UID through", () => {
    expect(pipe.transform("44", meta("collectionUID"))).toBe("44");
  });
});

describe("UidListPipe (#32)", () => {
  const pipe = new UidListPipe();

  it("reads a comma list", () => {
    expect(pipe.transform("1,#34E-1,730000", meta("uids"))).toEqual([
      "1",
      "#34E-1",
      "730000",
    ]);
  });

  it("reads a JSON array of strings", () => {
    expect(pipe.transform('["1","#34E-1"]', meta("uids"))).toEqual([
      "1",
      "#34E-1",
    ]);
  });

  it("refuses a JSON number inside the list", () => {
    expect(refusal(() => pipe.transform("[1,2]", meta("uids")))).toBe(
      'uids must be a UID: digits ("730000") or # and a number ("#34E-1")',
    );
  });

  it("refuses malformed JSON", () => {
    expect(refusal(() => pipe.transform("[1,", meta("uids")))).toBe(
      "uids must be a list of UIDs: a,b,c or a JSON array of strings",
    );
  });

  it("refuses an empty list and a bad element", () => {
    expect(refusal(() => pipe.transform("[]", meta("uids")))).toBe(
      "uids is required",
    );
    expect(refusal(() => pipe.transform("1,,2", meta("uids")))).toMatch(
      /must be a UID/,
    );
  });

  it("takes an array as it comes (a repeated query key, a body)", () => {
    expect(readUidList("uids", ["1", "2"])).toEqual(["1", "2"]);
    expect(refusal(() => readUidList("uids", ["1", 2]))).toMatch(
      /must be a UID/,
    );
  });
});

describe("readUid (#32)", () => {
  it("names the field it was given", () => {
    expect(refusal(() => readUid("uid1", "x"))).toMatch(/^uid1 must be/);
  });
});

describe("@IsUid (#32)", () => {
  class Dto {
    @IsUid()
    entityUid: unknown;

    @IsUid({ each: true })
    collections: unknown;
  }

  const check = async (values: Partial<Dto>) => {
    const dto = Object.assign(new Dto(), values);
    const errors = await validate(dto);
    return errors.map((e) => Object.values(e.constraints ?? {})).flat();
  };

  it("accepts UID text", async () => {
    expect(
      await check({ entityUid: "#34E-1", collections: ["1", "730000"] }),
    ).toEqual([]);
  });

  it("refuses a number, naming the field", async () => {
    expect(await check({ entityUid: 730000, collections: ["1"] })).toEqual([
      'entityUid must be a UID: digits ("730000") or # and a number ("#34E-1")',
    ]);
  });

  it("checks each element of a list", async () => {
    expect(await check({ entityUid: "1", collections: ["1", 2] })).toEqual([
      'each value in collections must be a UID: digits ("730000") or # and a number ("#34E-1")',
    ]);
  });
});
