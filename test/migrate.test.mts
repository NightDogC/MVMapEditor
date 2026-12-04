import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { migrate, hasStampPointWithoutId } from "../src/model/doc.ts";

const require = createRequire(import.meta.url);
const UE = require("../mvmap-ue.js");
const TYPES = require("../mvmap-types.js");

const v2 = () => ({
  id: "map_1",
  version: 2,
  name: "Map",
  areas: [{ id: "a1", name: "A", color: "#fff" }],
  rooms: [{ id: "r1", name: "R", areaId: "a1", color: null, notes: "", cells: ["0,0", "1,0"] }],
  structures: [{ id: "s1", name: "墙体", color: "#888", notes: "", rects: [{ x: 0, y: 0, w: 2, h: 2 }, { x: 5, y: 5, w: 1, h: 1 }] }],
  edgeStructs: [{ id: "e1", name: "Ledge", color: "#f00", notes: "", segs: [{ x1: 3, y1: 5, x2: 6, y2: 5 }, { x1: 0, y1: 0, x2: 0, y2: 1 }] }],
  stamps: [{ id: "m1", name: "Save", emoji: "💾", color: "#0af", notes: "", points: [{ id: "pt_a", x: 6, y: 4 }, { id: "pt_b", x: 7, y: 4 }] }],
  notes: [{ id: "n1", name: "N", text: "", color: "#ff0", x: 2, y: 3, expanded: false }],
  keys: [{ id: "k1", name: "K", color: "#0f0", x: 9, y: 2 }],
});

test("migrate reads only version-2 geometry: structures without rects, edges without segs, stamps without points load empty", () => {
  const d = migrate({
    structures: [{ id: "s", name: "x", color: "#fff", notes: "", cells: ["0,0"] }],
    edgeStructs: [{ id: "e", name: "x", color: "#fff", notes: "", edges: ["h:0,0"] }],
    stamps: [{ id: "m", name: "m", emoji: "⭐", color: "#fff", notes: "", cells: ["0,0"] }],
  });
  assert.deepEqual([d.structures[0].rects, d.edgeStructs[0].segs, d.stamps[0].points], [[], [], []]);
  assert.equal(d.version, 2);
});

test("migrate is idempotent on version-2 documents and quantizes fractional geometry to the 1/96 lattice", () => {
  const once = migrate(v2());
  assert.deepEqual(migrate(JSON.parse(JSON.stringify(once))), once);
  assert.deepEqual(once.rooms[0].cells, ["0,0", "1,0"], "rooms stay on whole cells");
  const d = migrate({
    structures: [{ id: "s", name: "x", color: "#fff", notes: "", rects: [{ x: 0.33333, y: 0, w: 1, h: 0.5 }, { x: 0, y: 0, w: "bad", h: 1 }] }],
    stamps: [{ id: "m", name: "m", emoji: "⭐", color: "#fff", notes: "", points: [{ x: 1.5, y: 2 }, { x: 1.5, y: 2 }] }],
  });
  assert.deepEqual(d.structures[0].rects, [{ x: 0.3333, y: 0, w: 1, h: 0.5 }]);
  assert.equal(d.stamps[0].points.length, 1, "duplicate stamp positions collapse");
});

test("migrate with the vocabulary never types an element by its name", () => {
  const named = migrate({ ...v2(), structures: [{ ...v2().structures[0], name: "地形" }] }, (x) => UE.migrateTypeData(x, TYPES));
  assert.equal(named.structures[0].typeId, undefined);
});

test("UE buildExportDoc keeps the version-2 geometry untouched", () => {
  const d = migrate(v2(), (x) => UE.migrateTypeData(x, TYPES));
  const out = UE.buildExportDoc(d, TYPES.regions, TYPES.types, TYPES.defaultStampCategories);
  assert.deepEqual(out.structures[0].rects, d.structures[0].rects);
  assert.deepEqual(out.edgeStructs[0].segs, d.edgeStructs[0].segs);
  assert.deepEqual(out.stamps[0].points, d.stamps[0].points);
  assert.equal(out.version, 2);
});

const idsOf = (d: { stamps: { points: { id: string }[] }[] }) => d.stamps.flatMap((s) => s.points.map((p) => p.id));

test("migrate gives every stamp point without an id a new one, unique across the map, in the element-id format", () => {
  const d = migrate({
    stamps: [
      { id: "m1", name: "a", emoji: "⭐", color: "#fff", notes: "", points: [{ x: 1, y: 2 }, { x: 3, y: 4 }] },
      { id: "m2", name: "b", emoji: "⭐", color: "#fff", notes: "", points: [{ x: 5, y: 6 }] },
    ],
  });
  const ids = idsOf(d);
  assert.equal(ids.length, 3);
  assert.equal(new Set(ids).size, 3);
  for (const id of ids) assert.match(id, /^pt_[a-z0-9]+$/);
});

test("migrate keeps stored point ids, and replaces an empty, non-string or repeated one", () => {
  const d = migrate({
    stamps: [
      { id: "m1", name: "a", emoji: "⭐", color: "#fff", notes: "", points: [{ id: "pt_keep", x: 1, y: 2 }, { id: "", x: 3, y: 4 }, { id: 7, x: 5, y: 6 }] },
      { id: "m2", name: "b", emoji: "⭐", color: "#fff", notes: "", points: [{ id: "pt_keep", x: 9, y: 9 }] },
    ],
  });
  const ids = idsOf(d);
  assert.equal(ids[0], "pt_keep");
  assert.equal(new Set(ids).size, 4);
  assert.ok(ids.slice(1).every((id) => id !== "pt_keep" && /^pt_/.test(id)));
});

test("hasStampPointWithoutId tells whether loading would hand out new point ids (so the editor saves them right away)", () => {
  const once = migrate(v2());
  assert.equal(hasStampPointWithoutId(once), false, "after migrate every point has a unique id");
  const st = (points: unknown[]) => ({ stamps: [{ id: "m", points }] });
  assert.equal(hasStampPointWithoutId(st([{ id: "pt_1", x: 0, y: 0 }, { x: 1, y: 0 }])), true, "one point without an id");
  assert.equal(hasStampPointWithoutId({ stamps: [{ id: "a", points: [{ id: "pt_1", x: 0, y: 0 }] }, { id: "b", points: [{ id: "pt_1", x: 1, y: 0 }] }] }), true, "repeated id");
  assert.equal(hasStampPointWithoutId({}), false);
});

/** The editor's load (state/store.ts migrateDoc). */
const load = (x: unknown) => migrate(x, (d) => UE.migrateTypeData(d, TYPES));

test("migrate with the vocabulary fills each stamp's anchor: the type's default, a locked type's anchor, SnapToGround when untyped", () => {
  const st = (id: string, typeId: string, anchor?: string) => ({ id, name: id, emoji: "⭐", color: "#fff", notes: "", typeId, anchor, points: [] });
  const d = load({
    stamps: [st("a", "SavePoint"), st("b", "FlyingEnemy"), st("c", "MoneyBox", "FloatInAir"), st("d", "FlyingEnemy", "SnapToGround"), st("e", "Unknown", "FloatInAir"), st("f", "WeakFlyingEnemy", "SnapToGround")],
  });
  assert.deepEqual(d.stamps.map((s) => s.anchor), ["SnapToGround", "FloatInAir", "FloatInAir", "FloatInAir", "FloatInAir", "SnapToGround"]);
  assert.equal(d.stamps[5].typeId, "WeakFlyingEnemy", "an old id is not migrated: 未分类, anchor kept");
});

test("loading gives a document without stamp categories the defaults, keeps a document's own with the defaults added after them, and keeps the version", () => {
  const fresh = load(v2());
  const defaults = TYPES.defaultStampCategories;
  assert.deepEqual(fresh.stampCategories, { ...defaults, types: defaults.types.map(({ importMethod, ...t }: { importMethod: string }) => t) }, "without importMethod");
  assert.equal(fresh.version, 2);
  const own = { submenus: [], types: [{ id: "T_1", label: "Mine", color: "#000000", emoji: "m" }] };
  const mine = load({ ...v2(), stampCategories: own, stamps: [{ id: "m", name: "x", emoji: "⭐", color: "#fff", notes: "", typeId: "T_1", points: [] }] });
  assert.deepEqual(mine.stampCategories, { submenus: [], types: [...own.types, ...fresh.stampCategories!.types] });
  assert.equal(mine.stamps[0].typeId, "T_1");
  assert.deepEqual(load(JSON.parse(JSON.stringify(fresh))), fresh, "loading again changes nothing");
});

test("stamp notes are kept per copy; empty or non-string ones are dropped", () => {
  const d = migrate({
    stamps: [
      { id: "s1", name: "S", color: "#fff", emoji: "⭐", notes: "", points: [{ id: "p1", x: 1, y: 1 }, { id: "p2", x: 2, y: 1, notes: "mine" }] },
      { id: "s2", name: "T", color: "#fff", emoji: "⭐", notes: "", points: [{ id: "p3", x: 3, y: 1, notes: "" }, { id: "p4", x: 4, y: 1, notes: 7 }] },
    ],
  });
  const [s1, s2] = d.stamps;
  assert.deepEqual(s1.points, [{ id: "p1", x: 1, y: 1 }, { id: "p2", x: 2, y: 1, notes: "mine" }]);
  assert.deepEqual(s2.points, [{ id: "p3", x: 3, y: 1 }, { id: "p4", x: 4, y: 1 }]);
  assert.deepEqual(migrate(JSON.parse(JSON.stringify(d))), d);
});
