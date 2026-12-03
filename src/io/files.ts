/* Documents: open, import / export JSON, export PNG. */
import type { MapDoc } from "../model/types.ts";
import { newDoc } from "../model/doc.ts";
import { CELL } from "../model/constants.ts";
import { S, undoStack, redoStack, migrateDoc, snapshot, commit } from "../state/store.ts";
import { docBBox } from "../state/layers.ts";
import { makeView, fitWorld } from "../render/view.ts";
import { drawWorld } from "../render/world.ts";
import { renderUI } from "../ui/panels.ts";
import { UE, REGIONS, FIXED_TYPES, TYPES_FILE } from "../ue.ts";
import { $, uid, clamp, saveBlob, slug } from "../util.ts";

const ueErrorText = (errs: string[]) => "Region / room number problems (the UE importer will reject these rooms):\n\n• " + errs.join("\n• ");
const categoryProblemText = (lines: string[]) =>
  "Stamp categories repaired on load (the file was edited by hand?). Stamps that used a dropped entry show red:\n\n• " + lines.join("\n• ");
const directionProblemText = (lines: string[]) =>
  "Directions (dir) the UE importer would reject, dropped on load: those items now face their type's default. Check them and export again:\n\n• " +
  lines.join("\n• ");

export function exportJSON(): void {
  const errs = UE.findUeFieldErrors(S.doc, REGIONS);
  if (errs.length && !confirm(ueErrorText(errs) + "\n\nExport anyway?")) return;
  S.doc.updated = Date.now();
  const blob = new Blob([JSON.stringify(UE.buildExportDoc(S.doc, REGIONS, FIXED_TYPES, TYPES_FILE.defaultStampCategories), null, 2)], { type: "application/json" });
  saveBlob(blob, slug(S.doc.name) + ".mvmap.json");
}

export function exportPNG(): void {
  const b = docBBox();
  if (!b) {
    alert("Nothing to export yet.");
    return;
  }
  const pad = 1;
  const x0 = Math.floor(b.x0) - pad, y0 = Math.floor(b.y0) - pad;
  const cols = Math.ceil(b.x1) + pad - x0, rows = Math.ceil(b.y1) + pad - y0;
  const scale = clamp(Math.floor(4096 / Math.max(cols, rows)), 8, 48);
  const w = cols * scale, h = rows * scale;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const cx = c.getContext("2d")!;
  const cam = { x: (x0 + cols / 2) * CELL, y: (y0 + rows / 2) * CELL, zoom: scale / CELL };
  drawWorld(cx, makeView(cam, w, h), { cursor: false, bg: "#12151b", labels: S.showLabels });
  c.toBlob((blob) => blob && saveBlob(blob, slug(S.doc.name) + ".png"), "image/png");
}

/** Opens `d` as the current map. `categoryProblems`: what loading cleaned out of a file's hand-edited stamp categories
    (UE.stampCategoryProblems of the file as read); `directionProblems`: the dirs loading dropped (UE.directionProblems
    of the file as read). Both are shown together with the region / room number problems. */
export function loadDoc(d: unknown, categoryProblems: string[] = [], directionProblems: string[] = []): void {
  S.doc = migrateDoc(d);
  S.sel = null;
  S.activeRoomId = null;
  S.activeStructId = null;
  S.activeEdgeId = null;
  S.activeStampId = null;
  S.activeAreaId = S.doc.areas[0].id;
  undoStack.length = 0;
  redoStack.length = 0;
  $<HTMLInputElement>("#map-name").value = S.doc.name;
  commit();
  fitWorld();
  const errs = UE.findUeFieldErrors(S.doc, REGIONS);
  const parts = [
    errs.length ? ueErrorText(errs) : "",
    categoryProblems.length ? categoryProblemText(categoryProblems) : "",
    directionProblems.length ? directionProblemText(directionProblems) : "",
  ].filter(Boolean);
  // after the map has had a chance to draw, so the user can see what the message is about
  if (parts.length) setTimeout(() => alert(parts.join("\n\n")), 50);
}

export function bindFiles(): void {
  $("#btn-export").onclick = exportJSON;
  $("#btn-png").onclick = exportPNG;
  $("#btn-import").onclick = () => $("#file-input").click();
  $<HTMLInputElement>("#file-input").onchange = (e) => {
    const inp = e.target as HTMLInputElement;
    const f = inp.files && inp.files[0];
    if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const raw: unknown = JSON.parse(String(rd.result));
        const categoryProblems = UE.stampCategoryProblems(raw);
        const directionProblems = UE.directionProblems(raw, TYPES_FILE);
        const d: MapDoc = migrateDoc(raw);
        d.id = uid("map"); // import as a new map, never clobber
        // the map you had open becomes the newest undo step, on top of its own history
        const before = snapshot();
        const history = undoStack.slice();
        loadDoc(d, categoryProblems, directionProblems);
        undoStack.push(...history, before);
        while (undoStack.length > 120) undoStack.shift();
        renderUI();
      } catch (err) {
        alert("Could not read that file: " + (err as Error).message);
      }
    };
    rd.readAsText(f);
    inp.value = "";
  };
  $("#btn-new").onclick = () => {
    if ((S.doc.rooms.length || S.doc.structures.length || S.doc.edgeStructs.length) && !confirm("Start a new map? The current one stays saved in your library.")) return;
    loadDoc(newDoc());
  };
}
