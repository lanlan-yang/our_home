-- 首批迁移：唯一小镇与固定小屋地块。
-- 迁移是显式、事务化、只向前的 SQL；应用启动只检查版本，不会自动执行本文件。

CREATE TABLE towns (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE plots (
  id TEXT PRIMARY KEY,
  town_id TEXT NOT NULL REFERENCES towns (id) ON DELETE CASCADE,
  plot_index INTEGER NOT NULL,
  label TEXT NOT NULL,
  x REAL NOT NULL,
  y REAL NOT NULL,
  width REAL NOT NULL,
  height REAL NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (town_id, plot_index)
);
