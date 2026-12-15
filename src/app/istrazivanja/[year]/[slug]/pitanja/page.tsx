import { getSurveyBySlug, getSurveyQuestions, getSurveyAnswers, buildAggregates, buildOtherAnswers } from '@/lib/surveys'
import { QuestionDistributionGrid } from '@/components/research/QuestionDistributionGrid'
import { TextAnswersList } from '@/components/research/TextAnswersList'
import { LegacyWebTrgovineQuestions } from '@/components/overview/LegacyWebTrgovineQuestions'

export default async function SurveyQuestionsPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params

  // web-trgovine-2026's write-ins were migrated as literal option rows (no
  // value_text), so it keeps the legacy reconstruction view — see
  // LegacyWebTrgovineQuestions. Generic-model surveys use the grid below.
  if (slug === 'web-trgovine-2026') return <LegacyWebTrgovineQuestions />

  const survey = await getSurveyBySlug(slug)
  if (!survey) return null

  const [questions, answers] = await Promise.all([
    getSurveyQuestions(survey.id),
    getSurveyAnswers(survey.id),
  ])
  const aggregates = buildAggregates(answers, questions)
  const otherAnswers = buildOtherAnswers(answers, questions)

  return (
    <div>
      <QuestionDistributionGrid questions={questions} aggregates={aggregates} otherAnswers={otherAnswers} />
      <TextAnswersList questions={questions} answers={answers} />
    </div>
  )
}
