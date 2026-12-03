import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSegs, subtractCollinear, eraseBox, splitByCells, translateSegs, type TSeg } from "../src/geom/segs.ts";
import { migrate, segToT, segFromT } from "../src/model/doc.ts";

/* Direction data while editing: a segment's `dir` is, like its thickness, not a coordinate. Every piece cut out of a
   segment keeps it, and collinear segments only merge when their directions match (absent being its own value).
   Stamp points: test/stamp-points.test.mts. The rules themselves: test/directions.test.mts. */

type D = "R" | "L" | "U" | "D";
const S = (x1: number, y1: number, x2: number, y2: number, dir?: D): TSeg => (dir === undefined ? { x1, y1, x2, y2 } : { x1, y1, x2, y2, dir });

test("normalizeSegs merges collinear segments only when their direction matches, and keeps it when turning a segment around", () => {
  assert.deepEqual(normalizeSegs([S(0, 0, 2, 0, "L"), S(2, 0, 5, 0, "L")]), [S(0, 0, 5, 0, "L")]);
  assert.deepEqual(normalizeSegs([S(0, 0, 2, 0, "L"), S(2, 0, 5, 0, "R")]), [S(0, 0, 2, 0, "L"), S(2, 0, 5, 0, "R")]);
  assert.deepEqual(normalizeSegs([S(0, 0, 2, 0), S(2, 0, 5, 0, "R")]), [S(0, 0, 2, 0), S(2, 0, 5, 0, "R")], "no dir is its own value");
  assert.deepEqual(normalizeSegs([S(0, 4, 0, 0, "L")]), [S(0, 0, 0, 4, "L")]);
});

test("a segment with both a thickness and a direction keeps both, and merges only with the same pair", () => {
  const a = { x1: 0, y1: 0, x2: 2, y2: 0, t: 1, dir: "L" as const };
  const b = { x1: 2, y1: 0, x2: 4, y2: 0, t: 1, dir: "L" as const };
  assert.deepEqual(normalizeSegs([a, b]), [{ x1: 0, y1: 0, x2: 4, y2: 0, t: 1, dir: "L" }]);
  assert.equal(normalizeSegs([a, { ...b, t: 2 }]).length, 2);
});

test("cutting, splitting and moving segments keep their direction", () => {
  assert.deepEqual(subtractCollinear([S(0, 0, 10, 0, "L")], [S(3, 0, 5, 0)]), [S(0, 0, 3, 0, "L"), S(5, 0, 10, 0, "L")]);
  for (const s of eraseBox([S(0, 0, 30, 10, "L")], { x: 10, y: 0, w: 5, h: 10 })) assert.equal(s.dir, "L");
  const { in: inside, out } = splitByCells([S(0, 48, 288, 48, "U")], 96, (mx) => Math.floor(mx / 96) === 1);
  assert.deepEqual(inside, [S(96, 48, 192, 48, "U")]);
  assert.ok(out.every((s) => s.dir === "U"));
  assert.deepEqual(translateSegs([S(0, 0, 1, 0, "D")], 5, 5), [S(5, 5, 6, 5, "D")]);
});

test("cell units <-> ticks keep the direction, and leave it out when there is none", () => {
  assert.deepEqual(segToT({ x1: 0, y1: 0, x2: 1, y2: 0, dir: "L" }), S(0, 0, 96, 0, "L"));
  assert.deepEqual(segFromT(S(0, 0, 96, 0, "L")), { x1: 0, y1: 0, x2: 1, y2: 0, dir: "L" });
  assert.deepEqual(segFromT(S(0, 0, 96, 0)), { x1: 0, y1: 0, x2: 1, y2: 0 });
});

test("loading keeps a dir that is one of R / L / U / D on segments and stamp points, whatever the type (checking it against the type comes later), and drops any other", () => {
  const d = migrate({
    edgeStructs: [
      {
        id: "e",
        name: "x",
        color: "#ffffff",
        notes: "",
        segs: [
          { x1: 0, y1: 0, x2: 2, y2: 0, dir: "L" },
          { x1: 0, y1: 5, x2: 2, y2: 5, dir: "x" },
          { x1: 0, y1: 9, x2: 2, y2: 9, dir: null },
        ],
      },
    ],
    stamps: [
      {
        id: "s",
        name: "x",
        color: "#ffffff",
        notes: "",
        emoji: "💾",
        points: [
          { id: "p1", x: 0, y: 0, dir: "U" },
          { id: "p2", x: 2, y: 0, dir: 1 },
          { id: "p3", x: 4, y: 0 },
        ],
      },
    ],
  });
  assert.deepEqual(d.edgeStructs[0].segs, [
    { x1: 0, y1: 0, x2: 2, y2: 0, dir: "L" },
    { x1: 0, y1: 5, x2: 2, y2: 5 },
    { x1: 0, y1: 9, x2: 2, y2: 9 },
  ]);
  assert.deepEqual(d.stamps[0].points, [
    { id: "p1", x: 0, y: 0, dir: "U" },
    { id: "p2", x: 2, y: 0 },
    { id: "p3", x: 4, y: 0 },
  ]);
});

test("loading a RetryEdge: an explicit default dir is dropped, and segments that then match merge with their neighbours", async () => {
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const TYPES = require("../mvmap-types.js");
  const UE = require("../mvmap-ue.js");
  const d = migrate(
    {
      edgeStructs: [
        {
          id: "r",
          name: "retry",
          color: "#ffffff",
          notes: "",
          typeId: "RetryEdge",
          segs: [
            { x1: 0, y1: 0, x2: 2, y2: 0, dir: "R" },
            { x1: 2, y1: 0, x2: 4, y2: 0 },
            { x1: 4, y1: 0, x2: 6, y2: 0, dir: "U" },
            { x1: 0, y1: 3, x2: 2, y2: 3, dir: "L" },
          ],
        },
      ],
    },
    (x) => UE.migrateTypeData(x, TYPES)
  );
  assert.deepEqual(d.edgeStructs[0].segs, [
    { x1: 0, y1: 0, x2: 6, y2: 0 },
    { x1: 0, y1: 3, x2: 2, y2: 3, dir: "L" },
  ]);
});
