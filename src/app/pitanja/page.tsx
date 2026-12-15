import { permanentRedirect } from 'next/navigation'

// Superseded by the "Sva pitanja" tab on the generic survey pages (Korak 4).
export default function PitanjaRedirect() {
  permanentRedirect('/istrazivanja/2026/web-trgovine-2026/pitanja')
}
