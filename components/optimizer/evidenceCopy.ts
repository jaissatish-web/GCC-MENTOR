const normalize = (copy: string) => copy.toLowerCase().replace(/\s+/g,' ').replace(/[.!:;,]+$/g,'').trim()

export function sameEvidenceWording(short: string, quoted: string): boolean {
  return normalize(short)===normalize(quoted)
}
