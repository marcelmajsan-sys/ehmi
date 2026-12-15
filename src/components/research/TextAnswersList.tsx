'use client'

import type { SurveyAnswerPublic, SurveyQuestion } from '@/lib/survey-types'

type Props = { questions: SurveyQuestion[]; answers: SurveyAnswerPublic[] }

export function TextAnswersList({ questions, answers }: Props) {
  const textQuestions = questions.filter(q => q.type === 'text')
  if (textQuestions.length === 0) return null

  return (
    <div className="grid sm:grid-cols-2 gap-6 mt-6">
      {textQuestions.map(q => {
        const values = answers.filter(a => a.question_id === q.id && a.value_text).map(a => a.value_text!)
        if (values.length === 0) return null
        return (
          <div key={q.key} className="bg-white rounded-xl border border-gray-200 p-5">
            <h3 className="text-sm font-semibold text-gray-800 mb-3 leading-snug">{q.label}</h3>
            <ul className="space-y-1.5 max-h-64 overflow-y-auto">
              {values.map((v, i) => (
                <li key={i} className="text-sm text-gray-700 border-b border-gray-50 last:border-0 pb-1.5">
                  {v}
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </div>
  )
}
