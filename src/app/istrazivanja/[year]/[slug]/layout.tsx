import { notFound } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth'
import { getSurveyBySlug, getSurveyQuestions, listSurveys } from '@/lib/surveys'
import { SurveyShell } from '@/components/research/SurveyShell'

export default async function SurveyLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ year: string; slug: string }>
}) {
  const { year, slug } = await params
  const [survey, current, allSurveys] = await Promise.all([
    getSurveyBySlug(slug),
    getCurrentUser(),
    listSurveys(),
  ])

  // getSurveyBySlug goes through the RLS-respecting client, so an unassigned
  // partner or a nonexistent slug both resolve to null here — 404 either way,
  // never leaking which slugs exist.
  if (!survey || String(survey.year) !== year) notFound()

  const questions = await getSurveyQuestions(survey.id)
  const hasRatings = questions.some(q => q.type === 'rating_group')

  return (
    <SurveyShell
      survey={survey}
      role={current?.role ?? 'partner'}
      allSurveys={allSurveys}
      hasRatings={hasRatings}
    >
      {children}
    </SurveyShell>
  )
}
