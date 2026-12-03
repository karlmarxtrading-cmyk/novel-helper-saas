/**
 * A deterministic stand-in with the same *shape* as the real acceptance
 * manuscript (ARTIFICIAL_SUPERINTELLIGENCE_BLACKOUT_PRODUCTION_READY(3).md):
 * ~340 KB, ~12,000 lines, a title block, ten "## Chapter N — TITLE" chapters,
 * many "###" sections, blockquotes, emphasis, thematic breaks, and mixed
 * Indonesian/English text with typographic punctuation.
 *
 * It is generated in memory and is NOT the novel: the prose is filler. The
 * same test suite runs against the real file whenever it is present (see
 * manuscript.ts).
 */
export const STAND_IN_TITLES = [
  'PERJALANAN SEBUAH TAKDIR',
  "GOD'S PLAN",
  'SUARA DARI MASA DEPAN',
  'KOTA TANPA INGATAN',
  'ARSIP YANG MENOLAK DIAM',
  'HARGA SEBUAH KEPASTIAN',
  'TIME MACHINE PARANOIA',
  'FORBIDDEN BOARD GAME',
  'RUANG TANPA SAKSI',
  'SEJARAH BENAR-BENAR TERTULIS BUKAN METAFORA',
]

const SECTIONS = [
  'TAKDIR BUKAN PENYEBAB', 'WAKTU YANG SEDANG HIDUP', 'SEBAB', 'JEMBATAN YANG TIDAK SEHARUSNYA ADA',
  'READ', 'SEND', 'CRE', 'CATATAN LAPANGAN', 'YANG TIDAK TERCATAT', 'PINTU KEDUA', 'SETELAH SUNYI', 'PROTOKOL',
]

const SENTENCES = [
  'Tidak ada yang bisa tahu gambaran utuhnya — itulah aturan pertama.',
  'Ia menatap layar itu lama, seolah menunggu jawaban yang tidak pernah dijanjikan.',
  'Di ruangan itu, waktu terasa seperti benda yang bisa dipindahkan.',
  'Mereka menyebutnya ORIGIN CREATOR, dan tak seorang pun berani bertanya mengapa.',
  '“Kau yakin ini bukan kebetulan?” tanyanya pelan.',
  'The log said *nothing had changed*, which was the most alarming line of all.',
  'Sejarah, katanya, bukan metafora; ia **benar-benar** ditulis.',
  'Hujan turun di atas kota yang lupa namanya sendiri.',
  'Setiap keputusan kecil ternyata sudah dihitung jauh sebelum ia lahir.',
  '‘Jangan dibuka,’ bisik suara itu, ‘belum waktunya.’',
  'Nobody in the room could explain why the clock ran backwards for exactly 3,5 detik.',
  'Mesin itu tidak pernah berbohong; ia hanya tidak pernah menjawab pertanyaan yang benar.',
  'Kalimat terakhir di arsip itu berbunyi: “déjà vu adalah bukti, bukan perasaan.”',
]

/** Small deterministic PRNG so the fixture is identical on every run. */
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 0x100000000
  }
}

export function buildStandInManuscript(): string {
  const rand = rng(20261003)
  const pick = <T,>(list: T[]) => list[Math.floor(rand() * list.length)]!
  const paragraph = () => {
    const n = rand() < 0.8 ? 1 : 2
    return Array.from({ length: n }, () => pick(SENTENCES)).join(' ')
  }
  const lines: string[] = [
    '# ARTIFICIAL SUPERINTELLIGENCE: BLACKOUT OF HISTORY',
    '',
    '*Sebuah novel*',
    '',
    '> “Tidak ada yang bisa tahu.”',
    '',
    '---',
    '',
  ]
  STAND_IN_TITLES.forEach((title, index) => {
    lines.push(`## Chapter ${index + 1} — ${title}`, '')
    const sections = 14 + Math.floor(rand() * 6)
    for (let s = 0; s < sections; s++) {
      if (s > 0) lines.push(`### ${SECTIONS[(index * 3 + s) % SECTIONS.length]}`, '')
      const blocks = 28 + Math.floor(rand() * 10)
      for (let b = 0; b < blocks; b++) {
        const roll = rand()
        if (roll < 0.08) lines.push(`> ${pick(SENTENCES)}`, `> ${pick(SENTENCES)}`, '')
        else if (roll < 0.11) lines.push('---', '')
        else if (roll < 0.14) lines.push(`*${pick(SENTENCES)}*`, '')
        else lines.push(paragraph(), '')
      }
    }
    if (index < STAND_IN_TITLES.length - 1) lines.push('---', '')
  })
  return lines.join('\n')
}
