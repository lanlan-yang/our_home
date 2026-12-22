# sprite-stacking 技能副本（vendored）

这里是从上游 `ply2d` 仓库复制进来的 `sprite-stacking` 技能包，用作四视图立体道具的**堆叠闸门**工具。仓库内的闸门命令只读这份副本，不再依赖只读的 `ply2d/` 参考目录。

## 来源

| 项目 | 值 |
| --- | --- |
| 上游仓库 | `danielwh2/ply2d`（本地克隆在 `ply2d/`，只作参考） |
| 上游路径 | `skills/sprite-stacking/` |
| 上游 commit | `d375859b6950fd9b33c91dbf69a991bbf1e4a784`（短号 `d375859`），tag `0.1.1` |
| commit 日期 | 2026-12-17 |
| 许可证 | MIT，Copyright (c) 2026 Daniel White，全文见同目录 `LICENSE` |
| 复制日期 | 2026-12-22 |

许可证文件来自上游仓库根目录 `ply2d/LICENSE`：上游技能目录 `skills/sprite-stacking/` 本身不带 LICENSE，所以连仓库根的许可证一起复制过来。

## 目录

```
tools/sprite-stacking/
├── LICENSE                  上游 MIT 许可证原文
├── SKILL.md                 上游技能说明
├── references/engines.md    上游渲染引擎参考
├── scripts/
│   ├── views_to_slices.py   闸门实际调用的四视图雕刻脚本
│   ├── viewer.html          --html 输出用的自包含转台模板
│   ├── articulate.py        （暂未纳入工作流）多部件关节
│   ├── rig_viewer.html      （暂未纳入工作流）
│   ├── runtime.js           （暂未纳入工作流）
│   └── vfx.py               （暂未纳入工作流）
├── requirements.txt         项目内虚拟环境的 Python 依赖
└── .venv/                   项目内虚拟环境（不入版本库）
```

本工作流只使用 `scripts/views_to_slices.py` 这条四视图切片路径；`articulate.py`、`vfx.py` 和多部件 rig 等能力一并复制过来保持技能包完整，但不在闸门里调用。

## 重建虚拟环境

```bash
python -m venv tools/sprite-stacking/.venv
tools/sprite-stacking/.venv/Scripts/python.exe -m pip install -r tools/sprite-stacking/requirements.txt
```

macOS/Linux 把 `Scripts` 换成 `bin`。闸门命令 `npm run check:views` 会自动解析这个 venv 里的 Python。

## 更新副本

上游更新时重新整包复制，并同步修改本文件里的 commit、日期与许可证信息，不要只改单个脚本。
