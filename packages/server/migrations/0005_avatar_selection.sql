-- 镇民分层化身选择（#21）：发型、发色、胡须、头饰、服装与衣服主色六项外观字段。
-- 只向前追加列；激活前全为 NULL，首次激活时必须一次写全，之后由“我的形象”整组更新。

ALTER TABLE residents ADD COLUMN avatar_hair_style TEXT;
ALTER TABLE residents ADD COLUMN avatar_hair_color TEXT;
ALTER TABLE residents ADD COLUMN avatar_facial_hair TEXT;
ALTER TABLE residents ADD COLUMN avatar_headwear TEXT;
ALTER TABLE residents ADD COLUMN avatar_outfit TEXT;
ALTER TABLE residents ADD COLUMN avatar_outfit_color TEXT;
