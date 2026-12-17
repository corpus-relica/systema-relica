import { parseMethodDSL } from "../method-dsl-parser";
import { extractInvokeTargets, lintMethodDSL } from "../dsl-validator";

// #1327: authoring refuses what the interpreter would ignore or only fail on
// when the step runs.
describe("lintMethodDSL", () => {
  const lint = (dsl: string) => lintMethodDSL(parseMethodDSL(dsl));

  it("accepts every key the interpreter writes", () => {
    expect(
      lint(`let $self = $entityUid.$entityName
let $u = $uomUid.$uomName
let $v = new($valueName)
$self > 5025 > $v [uom=$u, lhRole=$u, rhRole=$u, collection=$u, language=$u]
$v > 1726 > $self [definition=$t, partialDefinition=$t, fullDefinition=$t, lhName=$t, definedAs=$t]`),
    ).toEqual([]);
  });

  it("names an unknown bracket key, inside if: and for_each bodies too", () => {
    expect(
      lint(`let $self = $entityUid.$entityName
let $o = $otherUid.$otherName
if: $o exists
  $self > 1190 > $o [unit=$o]
  let $f = $self > 1190 > $o [desc=$o]`),
    ).toEqual([
      "Unknown bracket key [unit=…]: the interpreter would ignore it",
      "Unknown bracket key [desc=…]: the interpreter would ignore it",
    ]);
  });

  it("names an unknown assert validator once", () => {
    expect(
      lint(`let $self = $entityUid.$entityName
assert: noSuchCheck($self)
assert: noSuchCheck($self)
assert: endsGrounded($self)`),
    ).toEqual(["Unknown assert validator 'noSuchCheck'"]);
  });

  it("finds invoke targets in nested bodies", () => {
    expect(
      extractInvokeTargets(
        parseMethodDSL(`let $self = $entityUid.$entityName
invoke: rename($self, name=$self)
if: $self exists
  invoke: addAlias($self, name=$self)`),
      ).sort(),
    ).toEqual(["addAlias", "rename"]);
  });
});
