import { getSurveyBySlug, getSurveyQuestions, getSurveyAnswers, buildAggregates } from '@/lib/surveys'
import { QuestionDistributionGrid } from '@/components/research/QuestionDistributionGrid'
import { TextAnswersList } from '@/components/research/TextAnswersList'

export default async function SurveyQuestionsPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const survey = await getSurveyBySlug(slug)
  if (!survey) return null

  const [questions, answers] = await Promise.all([
    getSurveyQuestions(survey.id),
    getSurveyAnswers(survey.id),
  ])
  const aggregates = buildAggregates(answers, questions)

  return (
    <div>
      <QuestionDistributionGrid questions={questions} aggregates={aggregates} />
      <TextAnswersList questions={questions} answers={answers} />
    </div>
  )
}
