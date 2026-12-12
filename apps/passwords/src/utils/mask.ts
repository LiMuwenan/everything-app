/** 列表里只露出账号的两端，其余用 * 顶替；空账号原样返回空串 */
export function maskAccount(username: string): string {
  const text = username.trim()
  if (!text) return ''
  if (text.length <= 2) return '*'.repeat(text.length)
  if (text.length <= 6) return `${text[0]}${'*'.repeat(text.length - 2)}${text[text.length - 1]}`
  return `${text.slice(0, 2)}${'*'.repeat(text.length - 4)}${text.slice(-2)}`
}
