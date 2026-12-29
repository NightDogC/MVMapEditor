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

/* ── documents ─────────────────────────────────────────────────────── */

const TYPES = createRequire(import.meta.url)("../mvmap-types.js");
const CATS = TYPES.defaultStampCategories;
const seg = (x: number, dir?: unknown) => (dir === undefined ? { x1: x, y1: 0, x2: x, y2: 1 } : { x1: x, y1: 0, x2: x, y2: 1, dir });
const pt = (id: string, x: number, dir?: unknown) => (dir === undefined ? { id, x, y: 0 } : { id, x, y: 0, dir });
/** A file with a retry edge, a platform, a ground, a save point and a mechanism (no directions). */
function file(over: { retry?: unknown[]; platform?: unknown[]; ground?: unknown[]; save?: unknown[]; mech?: unknown[] } = {}) {
  return {
    structures: [{ id: "g", name: "ground", typeId: "Landscape", rects: over.ground ?? [{ x: 0, y: 5, w: 4, h: 1 }] }],
    edgeStructs: [
      { id: "r", name: "retry", typeId: "RetryEdge", segs: over.retry ?? [seg(1)] },
      { id: "p", name: "platform", typeId: "JumpOffPlatform", segs: over.platform ?? [{ x1: 0, y1: 3, x2: 2, y2: 3 }] },
    ],
    stamps: [
      { id: "s", name: "save", typeId: "SavePoint", points: over.save ?? [pt("p1", 0)] },
      { id: "m", name: "mech", typeId: "Mechanism", points: over.mech ?? [pt("p2", 2)] },
    ],
  };
}

test("a file without dir fields has no direction problems, and loads unchanged", () => {
  assert.deepEqual(UE.directionProblems(file(), TYPES), []);
  const out = UE.migrateTypeData(file(), TYPES);
  assert.deepEqual(out.edgeStructs[0].segs, [seg(1)]);
  assert.deepEqual(out.stamps[0].points, [pt("p1", 0)]);
});

test("loading reports each wrong dir with its element, item and error, and drops it; valid ones stay", () => {
  const raw = file({
    retry: [seg(1, "L"), seg(2, "U"), seg(3, "x")],
    platform: [{ x1: 0, y1: 3, x2: 2, y2: 3, dir: "R" }],
    ground: [{ x: 0, y: 5, w: 4, h: 1, dir: "L" }],
    save: [pt("p1", 0, "L"), pt("p3", 1, null)],
    mech: [pt("p2", 2, "R")],
  });
  assert.deepEqual(UE.directionProblems(raw, TYPES), [
    'Structure "ground" (g) rect #1: dir "L", but its type has no directions',
    'Edge structure "retry" (r) segment #2: dir "U" is not one of its type\'s directions (R, L)',
    'Edge structure "retry" (r) segment #3: dir "x" is not R, L, U or D',
    'Edge structure "platform" (p) segment #1: dir "R", but its type has no directions',
    'Stamp "save" (s) point p3: dir null is not R, L, U or D',
    'Stamp "mech" (m) point p2: dir "R", but its type has no directions',
  ]);
  const out = UE.migrateTypeData(raw, TYPES);
  assert.deepEqual(out.edgeStructs[0].segs, [seg(1, "L"), seg(2), seg(3)]);
  assert.deepEqual(out.edgeStructs[1].segs, [{ x1: 0, y1: 3, x2: 2, y2: 3 }]);
  assert.deepEqual(out.structures[0].rects, [{ x: 0, y: 5, w: 4, h: 1 }]);
  assert.deepEqual(out.stamps[0].points, [pt("p1", 0, "L"), pt("p3", 1)]);
  assert.deepEqual(out.stamps[1].points, [pt("p2", 2)]);
});

test("a dir is checked against the type the element loads as: an old typeId is migrated first", () => {
  const raw = { structures: [{ id: "w", name: "x", typeId: "Wall", rects: [{ x: 0, y: 0, w: 1, h: 1, dir: "R" }] }] };
  assert.deepEqual(UE.directionProblems(raw, TYPES), ['Structure "x" (w) rect #1: dir "R", but its type has no directions']);
});

test("stamp directions come from the file's own categories: a map whose SavePoint has none reports its dirs", () => {
  const raw = { ...file({ save: [pt("p1", 0, "L")] }), stampCategories: { submenus: [], types: [{ id: "SavePoint", label: "存档", color: "#000000", emoji: "S" }] } };
  assert.deepEqual(UE.directionProblems(raw, TYPES), ['Stamp "save" (s) point p1: dir "L", but its type has no directions']);
});

test("a malformed directions declaration in the stamp categories is reported and dropped on load", () => {
  const doc = { stampCategories: { submenus: [], types: [
    { id: "A", label: "a", color: "#000000", emoji: "a", directions: ["R", "R"] },
    { id: "B", label: "b", color: "#000000", emoji: "b", directions: [] },
    { id: "C", label: "c", color: "#000000", emoji: "c", directions: ["L", "R"] },
  ] } };
  assert.deepEqual(UE.stampCategoryProblems(doc), [
    'Type "A": directions ["R","R"] is not a list of distinct R, L, U, D, dropped',
    'Type "B": directions [] is not a list of distinct R, L, U, D, dropped',
  ]);
  const types = UE.fillStampCategories(doc, CATS).stampCategories.types;
  assert.deepEqual(types.map((t: { directions?: string[] }) => t.directions), [undefined, undefined, ["L", "R"]]);
});

test("export writes the structure / edge types that declare directions in elementTypes, and only valid dirs", () => {
  const doc = UE.migrateTypeData(file({ retry: [seg(1, "L"), seg(2)] }), TYPES);
  doc.edgeStructs[0].segs.push(seg(3, "U")); // can't come from the editor; export still drops it
  const out = UE.buildExportDoc(doc, TYPES.regions, TYPES.types, CATS);
  const declared = TYPES.types.filter((t: { directions?: Dir[] }) => t.directions);
  assert.deepEqual(out.elementTypes, declared.map((t: { id: string; layer: string; directions: Dir[] }) => ({ id: t.id, layer: t.layer, directions: t.directions })));
  assert.deepEqual(out.edgeStructs[0].segs, [seg(1, "L"), seg(2), seg(3)]);
  assert.deepEqual(out.stampCategories.types.find((t: { id: string }) => t.id === "SavePoint").directions, ["R", "L"]);
});

const vocab = (doc: object) => UE.vocabOf(doc, TYPES.types, CATS);

test("picking the default direction stores none; any other is stored", () => {
  const allowed = ["R", "L"];
  assert.equal(UE.storedDir("R", allowed), undefined);
  assert.equal(UE.storedDir("L", allowed), "L");
  assert.equal(UE.storedDir("L", ["L", "R"]), undefined);
});

test("changing an edge's type drops the dirs the new type doesn't allow", () => {
  const doc = UE.migrateTypeData(file({ retry: [seg(1, "L"), seg(2)] }), TYPES);
  const v = vocab(doc);
  const es = doc.edgeStructs[0];
  assert.deepEqual(UE.chooseType(es, "edge", "JumpOffPlatform", v).segs, [seg(1), seg(2)]);
  assert.deepEqual(UE.chooseType(es, "edge", "RetryEdge", v).segs, [seg(1, "L"), seg(2)], "same type: kept");
  assert.deepEqual(es.segs, [seg(1, "L"), seg(2)], "the input is left as it is");
});

test("changing a stamp's type drops the dirs the new type doesn't allow", () => {
  const doc = UE.migrateTypeData({ ...file({ save: [pt("p1", 0, "L")] }), stampCategories: CATS }, TYPES);
  const v = vocab(doc);
  assert.deepEqual(UE.chooseType(doc.stamps[0], "stamp", "Mechanism", v).points, [pt("p1", 0)]);
  assert.deepEqual(UE.chooseType(doc.stamps[0], "stamp", "PlayerStart", v).points, [pt("p1", 0, "L")]);
});

test("ticking directions in the category panel stores them in R, L, U, D order; unticking drops the dirs no longer allowed", () => {
  const doc = UE.migrateTypeData({ ...file({ save: [pt("p1", 0, "L"), pt("p3", 1, "R")] }), stampCategories: CATS }, TYPES);
  const typeOf = (d: { stampCategories: { types: { id: string; directions?: string[] }[] } }, id: string) => d.stampCategories.types.find((t) => t.id === id)!;
  const ud = UE.updateStampType(doc, "Mechanism", { directions: ["D", "U"] });
  assert.deepEqual(typeOf(ud, "Mechanism").directions, ["U", "D"]);
  const onlyR = UE.updateStampType(doc, "SavePoint", { directions: ["R"] });
  assert.deepEqual(typeOf(onlyR, "SavePoint").directions, ["R"]);
  assert.deepEqual(onlyR.stamps[0].points, [pt("p1", 0), pt("p3", 1)], "an explicit default R was already dropped on load");
  const none = UE.updateStampType(doc, "SavePoint", { directions: [] });
  assert.equal("directions" in typeOf(none, "SavePoint"), false);
  assert.deepEqual(none.stamps[0].points, [pt("p1", 0), pt("p3", 1)]);
  assert.deepEqual(UE.updateStampType(doc, "SavePoint", { directions: ["X"] }).stampCategories, doc.stampCategories, "not a direction: nothing changes");
});

test("a type without a directions field has none", () => {
  assert.equal(UE.directionsOfType({ id: "T" }), null);
  assert.equal(UE.directionsOfType(null), null);
  assert.equal(UE.defaultDirection(null), null);
});
