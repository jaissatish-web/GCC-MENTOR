import { notFound } from 'next/navigation'
import { EvidenceDemo } from './EvidenceDemo'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Job Evidence Map preview', robots: { index: false, follow: false } }

export default function EvidenceDemoPage() {
  if (process.env.VERCEL_ENV !== 'preview' || process.env.VERCEL_GIT_COMMIT_REF !== 'preview/optimizer-job-evidence') notFound()
  return <EvidenceDemo />
}
