// Instant loading fallback shown while a tab's (data-heavy) page renders, so
// switching tabs registers immediately instead of appearing to need several
// clicks. Rendered inside the survey shell, in place of the active tab content.
export default function Loading() {
  return (
    <div className="animate-pulse space-y-4 py-2">
      <div className="h-5 w-48 bg-gray-200 rounded" />
      <div className="grid sm:grid-cols-2 gap-5">
        <div className="h-48 bg-gray-100 rounded-xl border border-gray-200" />
        <div className="h-48 bg-gray-100 rounded-xl border border-gray-200" />
      </div>
    </div>
  )
}
