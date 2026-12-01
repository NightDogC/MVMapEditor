import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

/* Direction data shared with the UE importer: every case in direction-cases.json (the importer's parser tests the same
   file). Types declare `directions`, points / segments / rects carry `dir`. */

const UE = createRequire(import.meta.url)("../mvmap-ue.js");

type Dir = "R" | "L" | "U" | "D";
interface DeclCase {
  name: string;
  directions: unknown;
  expect: { directions: Dir[]; default: Dir } | { error: true };
}
interface ValueCase {
  name: string;
  directions: Dir[] | null;
  items: Record<string, unknown>[];
  expect: ({ dir: Dir | null } | { error: "unknown" | "notAllowed" | "noDirections" })[];
}
const { declarations, values } = JSON.parse(readFileSync(new URL("./direction-cases.json", import.meta.url), "utf8")) as {
  declarations: DeclCase[];
  values: ValueCase[];
};

for (const c of declarations) {
  test(`direction declaration: ${c.name}`, () => {
    const type = { id: "T", directions: c.directions };
    if ("error" in c.expect) {
      assert.equal(UE.isDirectionDecl(c.directions), false);
      assert.equal(UE.directionsOfType(type), null, "a malformed declaration gives the type no directions");
    } else {
      assert.equal(UE.isDirectionDecl(c.directions), true);
      assert.deepEqual(UE.directionsOfType(type), c.expect.directions);
      assert.equal(UE.defaultDirection(UE.directionsOfType(type)), c.expect.default);
    }
  });
}

for (const c of values) {
  test(`direction values: ${c.name}`, () => {
    c.items.forEach((item, i) => {
      const e = c.expect[i];
      if ("error" in e) assert.equal(UE.dirProblem(item, c.directions), e.error, `item ${i}`);
      else {
        assert.equal(UE.dirProblem(item, c.directions), null, `item ${i}`);
        assert.equal(UE.dirOf(item, c.directions), e.dir, `item ${i}`);
      }
    });
  });
}

test("a type without a directions field has none", () => {
  assert.equal(UE.directionsOfType({ id: "T" }), null);
  assert.equal(UE.directionsOfType(null), null);
  assert.equal(UE.defaultDirection(null), null);
});
