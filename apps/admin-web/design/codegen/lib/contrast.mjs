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
  const bg = parseColor(bgValue)
  const fg = composite(parseColor(fgValue), bg)
  const l1 = luminance(fg)
  const l2 = luminance(bg)
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1]
  return (hi + 0.05) / (lo + 0.05)
}

/** OKLCH → sRGB（Björn Ottosson 矩陣），供紙/墨 token 與身份色相斷言。 */
export function oklchToRgb(L, C, H) {
  const h = (H * Math.PI) / 180
  const a = C * Math.cos(h)
  const b = C * Math.sin(h)
  const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3)
  const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3)
  const s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3)
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
  const gamma = (c) => {
    const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(Math.max(c, 0), 1 / 2.4) - 0.055
    return Math.min(255, Math.max(0, Math.round(v * 255)))
  }
  return { r: gamma(lin[0]), g: gamma(lin[1]), b: gamma(lin[2]), a: 1 }
}

export function parseColor(value) {
  const m = String(value).match(
    /oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+))?\s*\)/,
  )
  if (m) {
    const rgb = oklchToRgb(+m[1], +m[2], +m[3])
    return { ...rgb, a: m[4] === undefined ? 1 : +m[4] }
  }
  return parseRgb(value)
}
