import { notFound } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth'
import {
  getSurveyBySlug,
  getSurveyQuestions,
  getSurveyAnswers,
  getSurveyResponses,
  getRespondentsPrivate,
} from '@/lib/surveys'
import { RespondentsGeneric } from '@/components/research/RespondentsGeneric'

export default async function SurveyRespondentsPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const survey = await getSurveyBySlug(slug)
  if (!survey) return null

  const current = await getCurrentUser()
  const isAdmin = current?.role === 'admin'
  // Respondent-level PII — admin only. Hide the route from partners entirely
  // (the tab is already admin-gated in SurveyShell; this blocks direct URLs).
  if (!isAdmin) notFound()

  const [questions, answers, responses, respondentsPrivate] = await Promise.all([
    getSurveyQuestions(survey.id),
    getSurveyAnswers(survey.id),
    getSurveyResponses(survey.id),
    // RLS-gated to admin already — resolves to [] for partner regardless.
    isAdmin ? getRespondentsPrivate(survey.id) : Promise.resolve([]),
  ])

  return (
    <RespondentsGeneric
      responses={responses}
      answers={answers}
      questions={questions}
      respondentsPrivate={respondentsPrivate}
      isAdmin={isAdmin}
    />
  )
}
