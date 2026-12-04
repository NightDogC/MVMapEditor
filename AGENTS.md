# AGENTS.md — 在 MVMapEditor 里写代码前必读

人和 coding agent 都按这里的规则改代码。规则写在这里，代码注释只写"这段代码为什么这样做"。

## 仓库速览

- 编辑器：Vite + TypeScript，源码在 `src/`。`mvmap-types.js`（词表）和 `mvmap-ue.js`（UE 导入器要读的字段的纯函数）是根目录下的普通脚本，和 UE 导入器、`export_mvmap_stamp_icons.py` 共用。
- 地图文件在 P4，不在 git：`NuoSoul/ArtResource/MVMapEditor/Export/`（`nuosoul.mvmap.json` 是主图）。UE 导入器在 NSProject（`NSMVMapImportSettings`）。
- 命令：`npm test`、`npm run typecheck`、`npm run build`、`npm run dev`。改完三个都要过。
- 真实地图的用例（`test/nuosoul-migration.test.js`）读 `Export/nuosoul.mvmap.json`，没有就跳过。要跑就把 P4 上的文件复制进来（`Export/` 在 `.gitignore` 里）。

## 搜索和读文件

- 搜代码用 `git grep`，或者排除 `dist/`、`Export/`、`node_modules/`：`dist/` 里是压缩过的整行 js，`Export/` 里是几百 KB 的地图。
- 不要读地图文件全文。要看里面的什么，写一行 node 取出来（`node -e 'const d=require("./Export/nuosoul.mvmap.json"); …'`）。
- `README.md` 很长，按标题找到要读的那一节再读。

## 类型和档位归谁

- 策划可以自己新建 stamp 类型和档位，名字、id 都可以随意起、随意改。
- 程序接手一个类型以后（在 UE 的 `StampTypes` 里配上它、加进 `mvmap-types.js` 的 `defaultStampCategories`），这个类型和它的档位的 id 就要和 UE 一一对应：由程序维护，策划不能再删改（分类面板里锁定）。
- 接手前已经画好的元素，由策划自己在 Inspector 里选上这个类型。**不按名字自动匹配**：没有 `typeId` 的元素就是未分类。
- 默认分类里的类型和档位每张地图都有：地图自己的分类里缺的，打开时补在后面（`mvmap-ue.js` 的 `addMissingDefaultEntries`）。

接手一个类型时：UE 侧在 `StampTypes` 里加了它，同时给本仓库提 PR，把它连同 id 加进 `defaultStampCategories`、`importMethod` 设成 `auto`。所有地图打开后它就是 auto，id 也锁定了，不用改地图文件；忘了提 PR 时，UE 导入汇总会报一行提醒。

UE 侧按 typeId 读配置的地方：`NSProject/Config/DefaultEditor.ini` 的 `[/Script/NSProjectEditor.NSMVMapImportSettings]`，`ClassByTypeId`（structure / edge 生成的类）、`StampTypes`（stamp 按类型、档位生成的东西）、`PlaceholderIconByTypeId`（占位图标）。manual 类型在 `PlaceholderIconByTypeId` 里也有图标，所以改 id、删类型之前不能只看 `importMethod`。

## 格式或 id 改了：改地图文件，不加兼容代码

- **不加常驻的兼容字段（`oldXxx`）或加载时迁移。** 编辑器只读现行格式。
- 格式或 id 改了，写一次性脚本把 P4 上的地图文件改掉：先让策划提交本地改动，跑脚本，提交 P4。脚本不进编辑器、不进仓库，在 PR 描述里写明脚本做了什么、改了哪些文件。
- 浏览器地图库里的地图不算数据源：格式改了以后，策划从 P4 重新导入。
- 确实要加一个兼容分支时，在代码旁写明为什么、什么时候删；写不出删除时间的不合入。
- 现在的加载流程（都是对现行格式的整理，不是兼容旧数据）：`src/model/doc.ts` 的 `migrate`（补缺的字段、丢掉坏数据、给没有 id 的点发 id）→ `fillStampCategories`（没有分类的新地图拿默认值；清理手改坏的分类并报告）→ `addMissingDefaultEntries` → `restorePendingTypeIds`（导出时没选完档位的 stamp）→ `migrateStampAnchors` → `cleanDirections`。

## Review 必查项

- 新增的可选字段：为什么可选？缺省值是什么？导出、UE 导入器都处理了吗？
- 新增的迁移分支、按名字或旧值猜的逻辑：按上一节，应该是一次性脚本。
- 改了存储格式：README 的格式一节和 UE 导入器同步了吗（需要时在 PR 里写清导入器要改什么）。

## 测试

- 测规则，不测具体的默认词表。比如"锁定 anchor 的类型都有 anchor"，而不是把默认类型列表、下拉顺序抄进测试；要用默认值时从 `mvmap-types.js` 读。这样加一个默认类型不会让不相关的测试失败。
- 删功能时连同它的测试一起删。

## 注释和文档

- 代码注释写这段代码为什么这样做，字段说明写在字段旁边；规则、流程写在这里或 README，不要在代码里重复。
- 不写超长的行：一段说明拆成几行。
