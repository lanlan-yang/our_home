-- 地图扩大到 96×54 瓦片（1536×864 像素）后重排 16 个小屋地块（ADR-0008）。
-- 只向前：先按 plot_index 原地更新既有 10 个地块到新坐标并保持 id 不变，
-- 再插入新增的 6 个地块（plot_index 10–15，id 与 @our-town/simulation 的 DEFAULT_PLOTS 一致）。
-- 全新数据库此时还没有小镇行：插入语句带 EXISTS 守门，由随后的 bootstrapTown 统一补齐种子数据，
-- 因此全新初始化与既有库升级都不会失败或产生重复实体。
-- 坐标与 @our-town/simulation 的 DEFAULT_PLOTS 一致：5×4 瓦片 = 80×64 地图像素，左上角对齐瓦片。
-- 迁移发布后不要原地改这些数字，后续调整请追加新的只向前迁移。

UPDATE plots SET x = 1008, y = 0, width = 80, height = 64 WHERE plot_index = 0;
UPDATE plots SET x = 1120, y = 0, width = 80, height = 64 WHERE plot_index = 1;
UPDATE plots SET x = 1248, y = 0, width = 80, height = 64 WHERE plot_index = 2;
UPDATE plots SET x = 1376, y = 0, width = 80, height = 64 WHERE plot_index = 3;
UPDATE plots SET x = 1072, y = 144, width = 80, height = 64 WHERE plot_index = 4;
UPDATE plots SET x = 1056, y = 480, width = 80, height = 64 WHERE plot_index = 5;
UPDATE plots SET x = 1440, y = 256, width = 80, height = 64 WHERE plot_index = 6;
UPDATE plots SET x = 1440, y = 448, width = 80, height = 64 WHERE plot_index = 7;
UPDATE plots SET x = 96, y = 32, width = 80, height = 64 WHERE plot_index = 8;
UPDATE plots SET x = 320, y = 16, width = 80, height = 64 WHERE plot_index = 9;

INSERT OR IGNORE INTO plots (id, town_id, plot_index, label, x, y, width, height, created_at)
SELECT '19598170-5c59-8629-8496-1b591e59894f', '6f1d3c1e-0b2a-4d55-9a41-1f0f2b8f7c11', 10, '第 11 号地块', 544, 32, 80, 64, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE EXISTS (SELECT 1 FROM towns WHERE id = '6f1d3c1e-0b2a-4d55-9a41-1f0f2b8f7c11');
INSERT OR IGNORE INTO plots (id, town_id, plot_index, label, x, y, width, height, created_at)
SELECT 'a3a30b97-54a3-8d2a-0ebd-a5a39ea303b8', '6f1d3c1e-0b2a-4d55-9a41-1f0f2b8f7c11', 11, '第 12 号地块', 96, 224, 80, 64, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE EXISTS (SELECT 1 FROM towns WHERE id = '6f1d3c1e-0b2a-4d55-9a41-1f0f2b8f7c11');
INSERT OR IGNORE INTO plots (id, town_id, plot_index, label, x, y, width, height, created_at)
SELECT '230ba246-520b-a0b3-9f20-210b280baa25', '6f1d3c1e-0b2a-4d55-9a41-1f0f2b8f7c11', 12, '第 13 号地块', 352, 224, 80, 64, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE EXISTS (SELECT 1 FROM towns WHERE id = '6f1d3c1e-0b2a-4d55-9a41-1f0f2b8f7c11');
INSERT OR IGNORE INTO plots (id, town_id, plot_index, label, x, y, width, height, created_at)
SELECT 'be7d5f65-5b7d-9aac-5c3f-bc7db97d5786', '6f1d3c1e-0b2a-4d55-9a41-1f0f2b8f7c11', 13, '第 14 号地块', 544, 256, 80, 64, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE EXISTS (SELECT 1 FROM towns WHERE id = '6f1d3c1e-0b2a-4d55-9a41-1f0f2b8f7c11');
INSERT OR IGNORE INTO plots (id, town_id, plot_index, label, x, y, width, height, created_at)
SELECT 'b4cca80c-57cc-acc5-ab32-b6ccb1cca353', '6f1d3c1e-0b2a-4d55-9a41-1f0f2b8f7c11', 14, '第 15 号地块', 128, 768, 80, 64, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE EXISTS (SELECT 1 FROM towns WHERE id = '6f1d3c1e-0b2a-4d55-9a41-1f0f2b8f7c11');
INSERT OR IGNORE INTO plots (id, town_id, plot_index, label, x, y, width, height, created_at)
SELECT '602af6a3-512a-b836-f9c9-622a632afb5c', '6f1d3c1e-0b2a-4d55-9a41-1f0f2b8f7c11', 15, '第 16 号地块', 1216, 768, 80, 64, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE EXISTS (SELECT 1 FROM towns WHERE id = '6f1d3c1e-0b2a-4d55-9a41-1f0f2b8f7c11');
