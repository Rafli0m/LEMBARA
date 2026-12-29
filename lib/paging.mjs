export function firstOfSpread(num, count) {
  return count === 2 ? num - ((num - 1) % 2) : num
}
export function canTurn(delta, touchWidth) {
  return Math.abs(delta) > Math.max(36, Math.min(115, touchWidth * 0.19))
}
export function same(a, b) {
  return a.num === b.num && a.anchor === b.anchor
}
export function fraction(num, stop, total, length) {
  if (num === total && stop === length) return 100
  return Math.min(99, Math.round((100 * (num - 1 + (length ? stop / length : 1))) / total))
}
// Cari batas yang muat menggunakan mesin tata letak browser, dalam titik kode Unicode.
export function splitText(chars, start, fits, reverse = false) {
  const available = reverse ? start : chars.length - start
  const chunk = (n) => chars.slice(reverse ? start - n : start, reverse ? start : start + n).join('')
  let left = 1,
    right = Math.min(available, 12000)
  while (left < right) {
    const mid = Math.ceil((left + right) / 2)
    if (fits(chunk(mid))) left = mid
    else right = mid - 1
  }
  if (!fits(chunk(left))) throw Error('Halaman terlalu kecil. Kurangi ukuran huruf.')
  let edge = reverse ? start - left : start + left
  if (left < available) {
    for (let i = 0; i < Math.min(60, left * 0.28); i++) {
      const n = reverse ? edge + i : edge - i
      if (/\s/u.test(chars[n - 1])) {
        edge = n
        break
      }
    }
  }
  return edge
}
