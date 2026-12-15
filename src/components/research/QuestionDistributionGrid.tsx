'use client'

import { useLang } from '@/lib/lang-context'
import { SurveyBarChart } from '@/components/charts/SurveyBarChart'
import { SurveyPieChart } from '@/components/charts/SurveyPieChart'
import type { AggMap, SurveyQuestion } from '@/lib/surveys'

type Props = {
  questions: SurveyQuestion[]
  aggregates: AggMap
  limit?: number
}

export function QuestionDistributionGrid({ questions, aggregates, limit }: Props) {
  const { t } = useLang()
  const chartable = questions.filter(q => q.type === 'single' || q.type === 'multi')
  const withData = chartable.filter(q => (aggregates[q.key]?.length ?? 0) > 0)
  const shown = limit ? withData.slice(0, limit) : withData

  if (shown.length === 0) {
    return <p className="text-sm text-gray-400 py-6 text-center">{t.surveyTabs.noQuestions}</p>
  }

  return (
    <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-6">
      {shown.map(q => {
        const data = aggregates[q.key] ?? []
        const isPie = data.length <= 4
        return (
          <div key={q.key} className="bg-white rounded-xl border border-gray-200 p-5">
            <h3 className="text-sm font-semibold text-gray-800 mb-4 leading-snug">{q.label}</h3>
            {isPie ? <SurveyPieChart data={data} /> : <SurveyBarChart data={data} />}
          </div>
        )
      })}
    </div>
  )
}
