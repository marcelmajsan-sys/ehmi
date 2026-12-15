'use client'

import { useMemo, useState } from 'react'
import { useLang } from '@/lib/lang-context'
import type { RespondentPrivate, SurveyAnswerPublic, SurveyQuestion, SurveyResponseRow } from '@/lib/surveys'

type Props = {
  responses: SurveyResponseRow[]
  answers: SurveyAnswerPublic[]
  questions: SurveyQuestion[]
  respondentsPrivate: RespondentPrivate[]
  isAdmin: boolean
}

function shortDate(iso: string | null, lang: string): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString(lang === 'en' ? 'en-GB' : 'hr-HR', { day: '2-digit', month: '2-digit', year: '2-digit' })
}

function formatAnswer(rows: SurveyAnswerPublic[]): string {
  if (rows[0]?.sub_key) {
    return rows.map(r => `${r.sub_key}: ${r.value_num}`).join(' · ')
  }
  const withOption = rows.filter(r => r.option)
  if (withOption.length) {
    return withOption.map(r => (r.value_text ? `${r.option} (${r.value_text})` : r.option)).join(', ')
  }
  const r = rows[0]
  if (r?.value_text) return r.value_text
  if (r?.value_num != null) return String(r.value_num)
  return '—'
}

export function RespondentsGeneric({ responses, answers, questions, respondentsPrivate, isAdmin }: Props) {
  const { t, lang } = useLang()
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const privateByResponse = useMemo(
    () => Object.fromEntries(respondentsPrivate.map(p => [p.response_id, p])),
    [respondentsPrivate]
  )

  const answersByResponse = useMemo(() => {
    const m = new Map<string, Map<string, SurveyAnswerPublic[]>>()
    for (const a of answers) {
      if (!m.has(a.response_id)) m.set(a.response_id, new Map())
      const byQ = m.get(a.response_id)!
      if (!byQ.has(a.question_id)) byQ.set(a.question_id, [])
      byQ.get(a.question_id)!.push(a)
    }
    return m
  }, [answers])

  const sorted = [...responses].sort((a, b) => (b.submitted_at ?? '').localeCompare(a.submitted_at ?? ''))

  if (sorted.length === 0) {
    return <p className="text-sm text-gray-400 py-12 text-center">{t.surveyTabs.noRespondents}</p>
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              <th className="text-left py-3 px-4 font-medium text-gray-500">{t.surveyTabs.anonCode}</th>
              <th className="text-left py-3 px-4 font-medium text-gray-500">{t.surveyTabs.submitted}</th>
              <th className="text-left py-3 px-4 font-medium text-gray-500">{t.surveyTabs.member}</th>
              <th className="py-3 px-4 w-8" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {sorted.map(r => {
              const isOpen = expandedId === r.id
              const priv = isAdmin ? privateByResponse[r.id] : undefined
              const identifier = priv?.webshop_url || priv?.email || `${priv?.first_name ?? ''} ${priv?.last_name ?? ''}`.trim() || r.anon_code

              return [
                <tr
                  key={r.id}
                  className={`hover:bg-gray-50 cursor-pointer transition-colors ${isOpen ? 'bg-blue-50' : ''}`}
                  onClick={() => setExpandedId(isOpen ? null : r.id)}
                >
                  <td className="py-3 px-4 font-medium text-gray-900">{isAdmin ? identifier : r.anon_code}</td>
                  <td className="py-3 px-4 text-gray-500">{shortDate(r.submitted_at, lang)}</td>
                  <td className="py-3 px-4 text-gray-500">{r.is_member == null ? '—' : r.is_member ? '✓' : '—'}</td>
                  <td className="py-3 px-4 text-center text-gray-400">
                    <span className={`inline-block transition-transform duration-150 ${isOpen ? 'rotate-180' : ''}`}>▾</span>
                  </td>
                </tr>,
                isOpen && (
                  <tr key={`${r.id}-exp`}>
                    <td colSpan={4} className="bg-blue-50 border-t border-blue-100 px-4 py-5">
                      <div className="max-w-4xl">
                        {isAdmin && priv && (
                          <div className="flex flex-wrap gap-x-6 gap-y-1 mb-4 text-xs text-gray-500">
                            {priv.email && <span>✉ {priv.email}</span>}
                            {priv.webshop_url && <span>🌐 {priv.webshop_url}</span>}
                          </div>
                        )}
                        <div className="grid sm:grid-cols-2 gap-x-8 gap-y-3">
                          {questions.map(q => {
                            const rows = answersByResponse.get(r.id)?.get(q.id)
                            if (!rows || !rows.length) return null
                            return (
                              <div key={q.key}>
                                <p className="text-xs font-medium text-gray-500 mb-0.5">{q.label}</p>
                                <p className="text-sm text-gray-900">{formatAnswer(rows)}</p>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    </td>
                  </tr>
                ),
              ]
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
