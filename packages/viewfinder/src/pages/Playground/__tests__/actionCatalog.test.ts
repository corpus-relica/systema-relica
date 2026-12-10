import { ALL_ACTIONS } from "../actionCatalog";

// #33: Portal refuses a UID sent as a JSON number (#32), so an example
// payload that holds one fails as soon as it is sent. Every UID-named key in
// an example is text or null, and every UID-named field is typed "uid".

const UID_KEY = /(^uid$|_uid$|Uid$|^uids$|_uids$|Uids$|^visibleCollections$)/;

const numbersIn = (value: unknown, path: string, found: string[]) => {
  if (Array.isArray(value)) {
    value.forEach((item, i) => numbersIn(item, `${path}[${i}]`, found));
  } else if (value && typeof value === "object") {
    for (const [key, inner] of Object.entries(value)) {
      const at = `${path}.${key}`;
      if (UID_KEY.test(key)) {
        const items = Array.isArray(inner) ? inner : [inner];
        if (items.some((item) => typeof item === "number")) found.push(at);
      }
      numbersIn(inner, at, found);
    }
  }
};

it("has no example payload with a UID as a number", () => {
  const found: string[] = [];
  for (const action of ALL_ACTIONS) {
    numbersIn(action.payloadExample, action.id, found);
  }
  expect(found).toEqual([]);
});

it("types no UID field as a number", () => {
  const numberUids = ALL_ACTIONS.flatMap((action) =>
    action.payloadFields
      .filter((field) => UID_KEY.test(field.name) && field.type === "number")
      .map((field) => `${action.id}.${field.name}`),
  );
  expect(numberUids).toEqual([]);
});
