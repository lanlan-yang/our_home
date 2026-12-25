-- 镇民骨架化身选择（#21 / ADR-0010）：改用单一化身 id 列，删除已退役的六项分层外观列。
-- 迁移前已激活的镇民 avatar_id 为 NULL，下次进入时强制补选骨架化身。

ALTER TABLE residents ADD COLUMN avatar_id TEXT;
ALTER TABLE residents DROP COLUMN avatar_hair_style;
ALTER TABLE residents DROP COLUMN avatar_hair_color;
ALTER TABLE residents DROP COLUMN avatar_facial_hair;
ALTER TABLE residents DROP COLUMN avatar_headwear;
ALTER TABLE residents DROP COLUMN avatar_outfit;
ALTER TABLE residents DROP COLUMN avatar_outfit_color;
