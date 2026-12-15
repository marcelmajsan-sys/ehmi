import { permanentRedirect } from 'next/navigation'

// Superseded by the "Istraži podatke (AI)" tab on the generic survey pages (Korak 4+5).
export default function ExploreRedirect() {
  permanentRedirect('/istrazivanja/2026/web-trgovine-2026/istrazi')
}
