import {
  getSurveyBySlug,
  getSurveyQuestions,
  getSurveyAnswers,
  getSurveyResponses,
  buildCourierRatings,
} from '@/lib/surveys'
import { CourierRatingsTable } from '@/components/research/CourierRatingsTable'

export default async function SurveyRatingsPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const survey = await getSurveyBySlug(slug)
  if (!survey) return null

  const [questions, answers, responses] = await Promise.all([
    getSurveyQuestions(survey.id),
    getSurveyAnswers(survey.id),
    getSurveyResponses(survey.id),
  ])
  const ratings = buildCourierRatings(answers, questions, responses.length)

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-6">
      <CourierRatingsTable ratings={ratings} />
    </div>
  )
}
