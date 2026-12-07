// Font families for the text menu: the fonts installed on this computer, or a short list of common ones
import { useEffect, useState } from 'react'

const FALLBACK = ['Inter Variable', 'Arial', 'Arial Black', 'Bahnschrift', 'Calibri', 'Cambria', 'Comic Sans MS', 'Consolas', 'Courier New',
  'Georgia', 'Impact', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana']

let cache: Promise<string[]> | null = null

async function load(): Promise<string[]> {
  const q = (window as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> }).queryLocalFonts
  if (!q) return FALLBACK
  try {
    const list = await q()
    const families = [...new Set(list.map((f) => f.family))].sort((a, b) => a.localeCompare(b))
    return families.length ? ['Inter Variable', ...families.filter((f) => f !== 'Inter Variable')] : FALLBACK
  } catch {
    return FALLBACK
  }
}

export function useFonts(): string[] {
  const [fonts, setFonts] = useState<string[]>(FALLBACK)
  useEffect(() => {
    cache ??= load()
    let live = true
    void cache.then((f) => { if (live) setFonts(f) })
    return () => { live = false }
  }, [])
  return fonts
}
