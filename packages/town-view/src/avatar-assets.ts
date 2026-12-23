/**
 * 化身层精灵的浏览器资源地址表：把素材库里每一张分层精灵静态导入，
 * 供 #21 的化身预览与场景渲染按层路径直接取图。Vite 会在打包时把 PNG 变成可加载 URL。
 */
import { resolveAvatarLayers, type AvatarSelection } from "./avatar";

// 基础身体与脸部。
import baseSprite from "../assets/library/avatar-base/sprite.png";
// 六款发型 × 四种自然发色。
import hairShortInk from "../assets/library/avatar-hair-short/sprite-ink.png";
import hairShortBrown from "../assets/library/avatar-hair-short/sprite-brown.png";
import hairShortChestnut from "../assets/library/avatar-hair-short/sprite-chestnut.png";
import hairShortFlax from "../assets/library/avatar-hair-short/sprite-flax.png";
import hairLongInk from "../assets/library/avatar-hair-long/sprite-ink.png";
import hairLongBrown from "../assets/library/avatar-hair-long/sprite-brown.png";
import hairLongChestnut from "../assets/library/avatar-hair-long/sprite-chestnut.png";
import hairLongFlax from "../assets/library/avatar-hair-long/sprite-flax.png";
import hairBunInk from "../assets/library/avatar-hair-bun/sprite-ink.png";
import hairBunBrown from "../assets/library/avatar-hair-bun/sprite-brown.png";
import hairBunChestnut from "../assets/library/avatar-hair-bun/sprite-chestnut.png";
import hairBunFlax from "../assets/library/avatar-hair-bun/sprite-flax.png";
import hairCurlyInk from "../assets/library/avatar-hair-curly/sprite-ink.png";
import hairCurlyBrown from "../assets/library/avatar-hair-curly/sprite-brown.png";
import hairCurlyChestnut from "../assets/library/avatar-hair-curly/sprite-chestnut.png";
import hairCurlyFlax from "../assets/library/avatar-hair-curly/sprite-flax.png";
import hairPonytailInk from "../assets/library/avatar-hair-ponytail/sprite-ink.png";
import hairPonytailBrown from "../assets/library/avatar-hair-ponytail/sprite-brown.png";
import hairPonytailChestnut from "../assets/library/avatar-hair-ponytail/sprite-chestnut.png";
import hairPonytailFlax from "../assets/library/avatar-hair-ponytail/sprite-flax.png";
import hairBuzzInk from "../assets/library/avatar-hair-buzz/sprite-ink.png";
import hairBuzzBrown from "../assets/library/avatar-hair-buzz/sprite-brown.png";
import hairBuzzChestnut from "../assets/library/avatar-hair-buzz/sprite-chestnut.png";
import hairBuzzFlax from "../assets/library/avatar-hair-buzz/sprite-flax.png";
// 四种胡须状态（无胡须不占图）。
import facialStubble from "../assets/library/avatar-facial-stubble/sprite.png";
import facialMustache from "../assets/library/avatar-facial-mustache/sprite.png";
import facialGoatee from "../assets/library/avatar-facial-goatee/sprite.png";
import facialBeard from "../assets/library/avatar-facial-beard/sprite.png";
// 六款头饰（无头饰不占图）。
import headwearStrawHat from "../assets/library/avatar-headwear-straw-hat/sprite.png";
import headwearCap from "../assets/library/avatar-headwear-cap/sprite.png";
import headwearBeanie from "../assets/library/avatar-headwear-beanie/sprite.png";
import headwearFlowerCrown from "../assets/library/avatar-headwear-flower-crown/sprite.png";
import headwearHeadphones from "../assets/library/avatar-headwear-headphones/sprite.png";
import headwearBunnyEars from "../assets/library/avatar-headwear-bunny-ears/sprite.png";
// 六款服装 × 六种主色。
import outfitGardenerMoss from "../assets/library/avatar-outfit-gardener/sprite-moss.png";
import outfitGardenerNavy from "../assets/library/avatar-outfit-gardener/sprite-navy.png";
import outfitGardenerBrick from "../assets/library/avatar-outfit-gardener/sprite-brick.png";
import outfitGardenerOchre from "../assets/library/avatar-outfit-gardener/sprite-ochre.png";
import outfitGardenerDenim from "../assets/library/avatar-outfit-gardener/sprite-denim.png";
import outfitGardenerPlum from "../assets/library/avatar-outfit-gardener/sprite-plum.png";
import outfitFisherMoss from "../assets/library/avatar-outfit-fisher/sprite-moss.png";
import outfitFisherNavy from "../assets/library/avatar-outfit-fisher/sprite-navy.png";
import outfitFisherBrick from "../assets/library/avatar-outfit-fisher/sprite-brick.png";
import outfitFisherOchre from "../assets/library/avatar-outfit-fisher/sprite-ochre.png";
import outfitFisherDenim from "../assets/library/avatar-outfit-fisher/sprite-denim.png";
import outfitFisherPlum from "../assets/library/avatar-outfit-fisher/sprite-plum.png";
import outfitPainterMoss from "../assets/library/avatar-outfit-painter/sprite-moss.png";
import outfitPainterNavy from "../assets/library/avatar-outfit-painter/sprite-navy.png";
import outfitPainterBrick from "../assets/library/avatar-outfit-painter/sprite-brick.png";
import outfitPainterOchre from "../assets/library/avatar-outfit-painter/sprite-ochre.png";
import outfitPainterDenim from "../assets/library/avatar-outfit-painter/sprite-denim.png";
import outfitPainterPlum from "../assets/library/avatar-outfit-painter/sprite-plum.png";
import outfitHikerMoss from "../assets/library/avatar-outfit-hiker/sprite-moss.png";
import outfitHikerNavy from "../assets/library/avatar-outfit-hiker/sprite-navy.png";
import outfitHikerBrick from "../assets/library/avatar-outfit-hiker/sprite-brick.png";
import outfitHikerOchre from "../assets/library/avatar-outfit-hiker/sprite-ochre.png";
import outfitHikerDenim from "../assets/library/avatar-outfit-hiker/sprite-denim.png";
import outfitHikerPlum from "../assets/library/avatar-outfit-hiker/sprite-plum.png";
import outfitTeaMoss from "../assets/library/avatar-outfit-tea/sprite-moss.png";
import outfitTeaNavy from "../assets/library/avatar-outfit-tea/sprite-navy.png";
import outfitTeaBrick from "../assets/library/avatar-outfit-tea/sprite-brick.png";
import outfitTeaOchre from "../assets/library/avatar-outfit-tea/sprite-ochre.png";
import outfitTeaDenim from "../assets/library/avatar-outfit-tea/sprite-denim.png";
import outfitTeaPlum from "../assets/library/avatar-outfit-tea/sprite-plum.png";
import outfitChefMoss from "../assets/library/avatar-outfit-chef/sprite-moss.png";
import outfitChefNavy from "../assets/library/avatar-outfit-chef/sprite-navy.png";
import outfitChefBrick from "../assets/library/avatar-outfit-chef/sprite-brick.png";
import outfitChefOchre from "../assets/library/avatar-outfit-chef/sprite-ochre.png";
import outfitChefDenim from "../assets/library/avatar-outfit-chef/sprite-denim.png";
import outfitChefPlum from "../assets/library/avatar-outfit-chef/sprite-plum.png";

/** 层路径到精灵 URL 的映射，键形如 `avatar-hair-short/sprite-brown.png`。 */
export const AVATAR_SPRITE_URLS: Readonly<Record<string, string>> = {
  "avatar-base/sprite.png": baseSprite,
  "avatar-hair-short/sprite-ink.png": hairShortInk,
  "avatar-hair-short/sprite-brown.png": hairShortBrown,
  "avatar-hair-short/sprite-chestnut.png": hairShortChestnut,
  "avatar-hair-short/sprite-flax.png": hairShortFlax,
  "avatar-hair-long/sprite-ink.png": hairLongInk,
  "avatar-hair-long/sprite-brown.png": hairLongBrown,
  "avatar-hair-long/sprite-chestnut.png": hairLongChestnut,
  "avatar-hair-long/sprite-flax.png": hairLongFlax,
  "avatar-hair-bun/sprite-ink.png": hairBunInk,
  "avatar-hair-bun/sprite-brown.png": hairBunBrown,
  "avatar-hair-bun/sprite-chestnut.png": hairBunChestnut,
  "avatar-hair-bun/sprite-flax.png": hairBunFlax,
  "avatar-hair-curly/sprite-ink.png": hairCurlyInk,
  "avatar-hair-curly/sprite-brown.png": hairCurlyBrown,
  "avatar-hair-curly/sprite-chestnut.png": hairCurlyChestnut,
  "avatar-hair-curly/sprite-flax.png": hairCurlyFlax,
  "avatar-hair-ponytail/sprite-ink.png": hairPonytailInk,
  "avatar-hair-ponytail/sprite-brown.png": hairPonytailBrown,
  "avatar-hair-ponytail/sprite-chestnut.png": hairPonytailChestnut,
  "avatar-hair-ponytail/sprite-flax.png": hairPonytailFlax,
  "avatar-hair-buzz/sprite-ink.png": hairBuzzInk,
  "avatar-hair-buzz/sprite-brown.png": hairBuzzBrown,
  "avatar-hair-buzz/sprite-chestnut.png": hairBuzzChestnut,
  "avatar-hair-buzz/sprite-flax.png": hairBuzzFlax,
  "avatar-facial-stubble/sprite.png": facialStubble,
  "avatar-facial-mustache/sprite.png": facialMustache,
  "avatar-facial-goatee/sprite.png": facialGoatee,
  "avatar-facial-beard/sprite.png": facialBeard,
  "avatar-headwear-straw-hat/sprite.png": headwearStrawHat,
  "avatar-headwear-cap/sprite.png": headwearCap,
  "avatar-headwear-beanie/sprite.png": headwearBeanie,
  "avatar-headwear-flower-crown/sprite.png": headwearFlowerCrown,
  "avatar-headwear-headphones/sprite.png": headwearHeadphones,
  "avatar-headwear-bunny-ears/sprite.png": headwearBunnyEars,
  "avatar-outfit-gardener/sprite-moss.png": outfitGardenerMoss,
  "avatar-outfit-gardener/sprite-navy.png": outfitGardenerNavy,
  "avatar-outfit-gardener/sprite-brick.png": outfitGardenerBrick,
  "avatar-outfit-gardener/sprite-ochre.png": outfitGardenerOchre,
  "avatar-outfit-gardener/sprite-denim.png": outfitGardenerDenim,
  "avatar-outfit-gardener/sprite-plum.png": outfitGardenerPlum,
  "avatar-outfit-fisher/sprite-moss.png": outfitFisherMoss,
  "avatar-outfit-fisher/sprite-navy.png": outfitFisherNavy,
  "avatar-outfit-fisher/sprite-brick.png": outfitFisherBrick,
  "avatar-outfit-fisher/sprite-ochre.png": outfitFisherOchre,
  "avatar-outfit-fisher/sprite-denim.png": outfitFisherDenim,
  "avatar-outfit-fisher/sprite-plum.png": outfitFisherPlum,
  "avatar-outfit-painter/sprite-moss.png": outfitPainterMoss,
  "avatar-outfit-painter/sprite-navy.png": outfitPainterNavy,
  "avatar-outfit-painter/sprite-brick.png": outfitPainterBrick,
  "avatar-outfit-painter/sprite-ochre.png": outfitPainterOchre,
  "avatar-outfit-painter/sprite-denim.png": outfitPainterDenim,
  "avatar-outfit-painter/sprite-plum.png": outfitPainterPlum,
  "avatar-outfit-hiker/sprite-moss.png": outfitHikerMoss,
  "avatar-outfit-hiker/sprite-navy.png": outfitHikerNavy,
  "avatar-outfit-hiker/sprite-brick.png": outfitHikerBrick,
  "avatar-outfit-hiker/sprite-ochre.png": outfitHikerOchre,
  "avatar-outfit-hiker/sprite-denim.png": outfitHikerDenim,
  "avatar-outfit-hiker/sprite-plum.png": outfitHikerPlum,
  "avatar-outfit-tea/sprite-moss.png": outfitTeaMoss,
  "avatar-outfit-tea/sprite-navy.png": outfitTeaNavy,
  "avatar-outfit-tea/sprite-brick.png": outfitTeaBrick,
  "avatar-outfit-tea/sprite-ochre.png": outfitTeaOchre,
  "avatar-outfit-tea/sprite-denim.png": outfitTeaDenim,
  "avatar-outfit-tea/sprite-plum.png": outfitTeaPlum,
  "avatar-outfit-chef/sprite-moss.png": outfitChefMoss,
  "avatar-outfit-chef/sprite-navy.png": outfitChefNavy,
  "avatar-outfit-chef/sprite-brick.png": outfitChefBrick,
  "avatar-outfit-chef/sprite-ochre.png": outfitChefOchre,
  "avatar-outfit-chef/sprite-denim.png": outfitChefDenim,
  "avatar-outfit-chef/sprite-plum.png": outfitChefPlum,
};

/** 把一套化身选择解析成按叠放顺序排列的精灵 URL 列表，页面按顺序依次绘制即可。 */
export function resolveAvatarSpriteUrls(selection: AvatarSelection): string[] {
  return resolveAvatarLayers(selection).map((layer) => {
    const url = AVATAR_SPRITE_URLS[layer.path];
    if (!url) throw new RangeError(`化身精灵地址表缺少 ${layer.path}`);
    return url;
  });
}
