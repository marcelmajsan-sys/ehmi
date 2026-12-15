import { getCurrentUser } from '@/lib/auth'
import { listSurveys, listPublicSurveys, type Survey } from '@/lib/surveys'
import { ResearchHomeContent } from '@/components/research/ResearchHomeContent'

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ godina?: string }>
}) {
  const [{ godina }, current] = await Promise.all([searchParams, getCurrentUser()])
  // Logged-in users get the RLS-scoped list (their assigned surveys); anonymous
  // visitors get the public list of published/collecting surveys.
  const surveys = current ? await listSurveys() : await listPublicSurveys()

  const byYear: Record<number, Survey[]> = {}
  for (const s of surveys) (byYear[s.year] ??= []).push(s)
  const years = Object.keys(byYear).map(Number).sort((a, b) => b - a)

  const requestedYear = godina ? Number(godina) : null
  const selectedYear = requestedYear && byYear[requestedYear] ? requestedYear : (years[0] ?? null)

  const firstSurvey = selectedYear ? byYear[selectedYear]?.[0] : surveys[0]
  const firstSurveyHref = firstSurvey ? `/istrazivanja/${firstSurvey.year}/${firstSurvey.slug}/istrazi` : null

  return (
    <ResearchHomeContent
      years={years}
      selectedYear={selectedYear}
      surveysByYear={byYear}
      role={current?.role ?? 'partner'}
      isAuthenticated={!!current}
      firstSurveyHref={firstSurveyHref}
    />
  )
}
