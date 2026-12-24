## Agent skills

### Issue tracker

Issues live in this repo's GitHub Issues (`lanlan-yang/our_home`), managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Triage uses the five default canonical labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

### 页面与画布验证

改动 `packages/town-view/src/mount.ts`、`packages/web/src/App.tsx` 或画布渲染后，运行 `npm test -w @our-town/server`（真实 Chrome 端到端）或完整 `npm test`；只跑 town-view 单测覆盖不到页面挂载。

### 3D 精灵资产

需要制作带 3D 体积的像素**精灵**（树、灌木等有机形态）时，使用项目内 skill：`.trae/skills/blender-3d-asset/SKILL.md`。

需要制作或修改带骨架、8 向走路动画的**烘焙帧表**化身（Blender 低模角色 → `atlas.png` + `character.json`）时，使用项目内 skill：`.trae/skills/blender-baked-character/SKILL.md`。
