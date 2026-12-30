/* Confirmation before an edit that cuts rooms off from the UE levels already made for them. */
import { S } from "../state/store.ts";
import { UE, type RenumberChange } from "../ue.ts";

/** Ask before `change` when it renumbers any room (UE.renumberedRooms); `what` says what the user is about to do.
    True: go ahead. The editor can't tell which rooms are in UE, so this only warns: the import does the checking. */
export function confirmRenumber(change: RenumberChange, what: string): boolean {
  const n = UE.renumberedRooms(S.doc, change).length;
  if (!n) return true;
  const count = "area" in change ? [`影响 ${n} 个有编号的房间。`] : [];
  return confirm([what, ...count, "已导入 UE 的房间会对不上原来的关卡，美术内容不会跟过去。"].join("\n"));
}
