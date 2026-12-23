-- 把既有 10 个小屋地块从旧抽象 5×2 网格坐标迁到 64×36 瓦片（16 像素）的俯视地图坐标（#42）。
-- 只向前：按 plot_index 原地更新位置与尺寸，地块 id 保持不变，不新增或删除任何实体。
-- 坐标与 @our-town/simulation 的 DEFAULT_PLOTS 一致：5×4 瓦片 = 80×64 地图像素，左上角对齐瓦片。

UPDATE plots SET x = 128, y = 16, width = 80, height = 64 WHERE plot_index = 0;
UPDATE plots SET x = 464, y = 96, width = 80, height = 64 WHERE plot_index = 1;
UPDATE plots SET x = 256, y = 128, width = 80, height = 64 WHERE plot_index = 2;
UPDATE plots SET x = 16, y = 272, width = 80, height = 64 WHERE plot_index = 3;
UPDATE plots SET x = 336, y = 320, width = 80, height = 64 WHERE plot_index = 4;
UPDATE plots SET x = 160, y = 352, width = 80, height = 64 WHERE plot_index = 5;
UPDATE plots SET x = 944, y = 352, width = 80, height = 64 WHERE plot_index = 6;
UPDATE plots SET x = 288, y = 480, width = 80, height = 64 WHERE plot_index = 7;
UPDATE plots SET x = 672, y = 496, width = 80, height = 64 WHERE plot_index = 8;
UPDATE plots SET x = 896, y = 512, width = 80, height = 64 WHERE plot_index = 9;
