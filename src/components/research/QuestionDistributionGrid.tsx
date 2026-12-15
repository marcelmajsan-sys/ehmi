'use client'

import { useLang } from '@/lib/lang-context'
import { SurveyBarChart } from '@/components/charts/SurveyBarChart'
import { SurveyPieChart } from '@/components/charts/SurveyPieChart'
import type { AggMap, OtherAnswerMap, SurveyQuestion } from '@/lib/survey-types'

type Props = {
  questions: SurveyQuestion[]
  aggregates: AggMap
  otherAnswers?: OtherAnswerMap
  limit?: number
  // Explicit, ordered list of question keys to feature. Overrides `limit` and
  // the default "first N by position" selection; keys without chart data are
  // silently skipped.
  featuredKeys?: string[]
}

export function QuestionDistributionGrid({ questions, aggregates, otherAnswers = {}, limit, featuredKeys }: Props) {
  const { t, lang } = useLang()
  const isEn = lang === 'en'
  const chartable = questions.filter(q => q.type === 'single' || q.type === 'multi')
  const withData = chartable.filter(q => (aggregates[q.key]?.length ?? 0) > 0)
  let shown: SurveyQuestion[]
  if (featuredKeys && featuredKeys.length) {
    const byKey = new Map(withData.map(q => [q.key, q]))
    shown = featuredKeys.map(k => byKey.get(k)).filter((q): q is SurveyQuestion => Boolean(q))
  } else {
    shown = limit ? withData.slice(0, limit) : withData
  }

  if (shown.length === 0) {
    return <p className="text-sm text-gray-400 py-6 text-center">{t.surveyTabs.noQuestions}</p>
  }

  return (
    <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-6">
      {shown.map(q => {
        const data = aggregates[q.key] ?? []
        const isPie = data.length <= 4
        const others = otherAnswers[q.key] ?? []
        const otherTotal = others.reduce((s, o) => s + o.count, 0)
        return (
          <div key={q.key} className="bg-white rounded-xl border border-gray-200 p-5">
            <h3 className="text-sm font-semibold text-gray-800 mb-4 leading-snug">{q.label}</h3>
            {isPie ? <SurveyPieChart data={data} /> : <SurveyBarChart data={data} />}

            {others.length > 0 && (
              <details className="mt-4 border-t border-gray-100 pt-3">
                <summary className="text-xs font-semibold text-gray-500 cursor-pointer select-none hover:text-gray-700">
                  {isEn
                    ? `"Other" answers (${others.length} distinct · ${otherTotal} responses)`
                    : `Odgovori pod "Ostalo" (${others.length} različitih · ${otherTotal} odgovora)`}
                </summary>
                <ul className="mt-2.5 space-y-1">
                  {others.map((o, i) => (
                    <li key={i} className="flex items-center gap-2 text-xs text-gray-700">
                      <span className="flex-1 break-words">{o.answer_value}</span>
                      {o.count > 1 && (
                        <span className="text-gray-400 tabular-nums shrink-0">×{o.count}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )
      })}
    </div>
  )
}
