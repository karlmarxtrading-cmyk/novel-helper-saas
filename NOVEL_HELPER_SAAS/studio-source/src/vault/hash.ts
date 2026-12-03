/**
 * A fast, synchronous 64-bit content fingerprint (two interleaved 32-bit
 * multiplicative hashes, after "cyrb53") plus the text length.
 *
 * It answers "is this the same text?" — for skipping identical snapshots and
 * for telling a file that really changed from one that was merely touched.
 * It is not a security primitive and is never used as one.
 */
export function checksum(text: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0')
  return `${hex(h2)}${hex(h1)}-${text.length.toString(36)}`
}
