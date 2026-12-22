/** Vite 会把导入的 PNG 变成可访问的 URL 字符串。 */
declare module "*.png" {
  /** 构建工具生成的图片资源地址。 */
  const url: string;
  export default url;
}
