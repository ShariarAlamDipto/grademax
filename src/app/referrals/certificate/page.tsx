import type { Metadata } from "next"
import CertificateClient from "./CertificateClient"

export const metadata: Metadata = {
  title: "Campus Ambassador certificate",
  robots: { index: false, follow: false },
}

export default function CertificatePage() {
  return <CertificateClient />
}
