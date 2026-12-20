import { bindHostOf } from "../bind-host";

it("defaults to 127.0.0.1 with nothing set", () => {
  expect(bindHostOf("ARCHIVIST", {})).toBe("127.0.0.1");
});

it("a service's own setting wins over BIND_HOST", () => {
  const env = { BIND_HOST: "10.0.0.5", PORTAL_BIND_HOST: "0.0.0.0" };
  expect(bindHostOf("PORTAL", env)).toBe("0.0.0.0");
  expect(bindHostOf("ARCHIVIST", env)).toBe("10.0.0.5");
});

it("an empty setting counts as unset", () => {
  expect(bindHostOf("SHUTTER", { SHUTTER_BIND_HOST: "", BIND_HOST: "" })).toBe(
    "127.0.0.1",
  );
  expect(
    bindHostOf("SHUTTER", { SHUTTER_BIND_HOST: "", BIND_HOST: "10.0.0.5" }),
  ).toBe("10.0.0.5");
});
