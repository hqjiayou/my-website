/** 原始错误文本里没有中日文字符时，视为"原文"（如 Internal Server Error、请求路径），只放进详情。 */
const CJK = /[\u3040-\u30ff\u3400-\u9fff]/

export function isRawErrorText(text: string | null | undefined): boolean {
  if (!text) return false
  return !CJK.test(text)
}
