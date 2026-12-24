/**
 * `@our-town/town-view` 的公共入口：分层化身素材目录与精灵地址表、骨架化身清单解析与场景运行时、
 * 化身外观选择与浏览器加载回退、相机换算与平移、场景骨架与地面裁切、显示尺寸、
 * 植物微摆与花瓣/枫叶飘落等轻动效、键盘输入以及浏览器挂载函数都从这里导出，页面层只需要引用这个包。
 */
export * from "./avatar";
export { AVATAR_SPRITE_URLS, resolveAvatarSpriteUrls } from "./avatar-assets";
export * from "./avatar-look";
export {
  BAKED_CHARACTER_RESOURCES,
  applyAvatarLook,
  loadAvatarLookImages,
  loadAvatarLookWithFallback,
  loadBakedCharacter,
  loadLayeredAvatarImage,
  type BakedCharacterResource,
  type LoadedAvatarLook,
} from "./avatar-loader";
export * from "./avatar-runtime";
export * from "./baked-character";
export * from "./camera";
export * from "./constants";
export * from "./display";
export * from "./ground-layout";
export * from "./layout";
export * from "./leaves";
export * from "./props";
export * from "./scene";
export * from "./sway";
export { attachKeyboardPanInput, type KeyboardPanInput } from "./input";
export { mountTownView, type TownViewHandle } from "./mount";
