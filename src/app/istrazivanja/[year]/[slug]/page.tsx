import {
  getSurveyBySlug,
  getSurveyQuestions,
  getSurveyAnswers,
  getSurveyResponses,
  buildAggregates,
  buildCourierRatings,
} from '@/lib/surveys'
import { LegacyWebTrgovineOverview } from '@/components/overview/LegacyWebTrgovineOverview'
import { SurveyOverviewGeneric } from '@/components/research/SurveyOverviewGeneric'

export default async function SurveyOverviewPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params

  // Hand-curated narrative Pregled predates the generic model — kept as-is
  // rather than rebuilt generically (see LegacyWebTrgovineOverview).
  if (slug === 'web-trgovine-2026') return <LegacyWebTrgovineOverview />

  const survey = await getSurveyBySlug(slug)
  if (!survey) return null // layout already calls notFound() before this renders

  const [questions, answers, responses] = await Promise.all([
    getSurveyQuestions(survey.id),
    getSurveyAnswers(survey.id),
    getSurveyResponses(survey.id),
  ])
  const aggregates = buildAggregates(answers, questions)
  const ratings = buildCourierRatings(answers, questions, responses.length)

  return (
    <SurveyOverviewGeneric
      survey={survey}
      questions={questions}
      aggregates={aggregates}
      ratings={ratings}
      totalRespondents={responses.length}
    />
  )
}
