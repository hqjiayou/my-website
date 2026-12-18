/**
 * WCAG 对比度计算（设计内核 codegen 用，零依赖）。
 * 支持 rgb(r g b) / rgb(r g b / a) 两种写法；alpha 先与底色合成再算相对亮度。
 */
export function parseRgb(value) {
  const m = String(value).match(
    /rgb\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+))?\s*\)/,
  )
  if (!m) throw new Error(`contrast: 无法解析颜色值 ${value}`)
  return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] }
}

function composite(fg, bg) {
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  }
}

function luminance({ r, g, b }) {
  const f = (c) => {
    c /= 255
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

/** fg/bg 为 rgb() 字符串；返回对比度数值（如 4.75）。 */
export function contrastRatio(fgValue, bgValue) {
  const bg = parseRgb(bgValue)
  const fg = composite(parseRgb(fgValue), bg)
  const l1 = luminance(fg)
  const l2 = luminance(bg)
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1]
  return (hi + 0.05) / (lo + 0.05)
}
