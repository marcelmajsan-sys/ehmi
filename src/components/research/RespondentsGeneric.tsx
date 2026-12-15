'use client'

import { useMemo, useState } from 'react'
import { useLang } from '@/lib/lang-context'
import { formatAnswerCell, type RespondentPrivate, type SurveyAnswerPublic, type SurveyQuestion, type SurveyResponseRow } from '@/lib/survey-types'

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

export function RespondentsGeneric({ responses, answers, questions, respondentsPrivate, isAdmin }: Props) {
  const { t, lang } = useLang()
  const isEn = lang === 'en'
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

  // A respondent "wants to join" the association when either:
  //  • an answer option signals intent to join — e.g. logistika's membership
  //    question has the option "Ne, ali planiram postati" (not a member yet,
  //    but plans to); or
  //  • (web-trgovine) they answered "Da" to the "…kod za 20% popusta za prvo
  //    učlanjenje?" question — detected as the membership-interest question.
  const interestQuestionId = useMemo(() => {
    const q = questions.find(q =>
      /u[čc]lanjenj|postati\s+[čc]lan/i.test(q.label) && !/za[šs]to/i.test(q.label)
    )
    return q?.id ?? null
  }, [questions])

  const WANTS_OPTION_RE = /planiram\s+postati|želim\s+(se\s+)?u[čc]laniti|želim\s+postati|postati\s+[čc]lan/i

  function wantsToJoin(responseId: string): boolean {
    const byQ = answersByResponse.get(responseId)
    if (!byQ) return false
    for (const rows of byQ.values()) {
      if (rows.some(a => WANTS_OPTION_RE.test(a.option ?? ''))) return true
    }
    if (interestQuestionId) {
      const rows = byQ.get(interestQuestionId)
      if (rows?.some(a => (a.option ?? '').trim().toLowerCase() === 'da')) return true
    }
    return false
  }

  const [memberFilter, setMemberFilter] = useState<'all' | 'da' | 'ne' | 'zeli'>('all')

  const sorted = [...responses].sort((a, b) => (b.submitted_at ?? '').localeCompare(a.submitted_at ?? ''))

  if (sorted.length === 0) {
    return <p className="text-sm text-gray-400 py-12 text-center">{t.surveyTabs.noRespondents}</p>
  }

  const memberStatus = (r: SurveyResponseRow): 'da' | 'zeli' | 'ne' =>
    r.is_member ? 'da' : wantsToJoin(r.id) ? 'zeli' : 'ne'
  const counts: Record<'all' | 'da' | 'ne' | 'zeli', number> = { all: sorted.length, da: 0, ne: 0, zeli: 0 }
  for (const r of sorted) counts[memberStatus(r)]++
  const visible = memberFilter === 'all' ? sorted : sorted.filter(r => memberStatus(r) === memberFilter)
  const filters: { key: 'all' | 'da' | 'ne' | 'zeli'; label: string }[] = [
    { key: 'all', label: isEn ? 'All' : 'Svi' },
    { key: 'da', label: 'Da' },
    { key: 'ne', label: 'Ne' },
    { key: 'zeli', label: 'ŽELI' },
  ]

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <span className="text-xs font-medium text-gray-500 mr-1">{t.surveyTabs.member}:</span>
        {filters.map(f => (
          <button
            key={f.key}
            onClick={() => setMemberFilter(f.key)}
            className={`text-xs font-medium px-3 py-1.5 rounded-full border transition-colors ${
              memberFilter === f.key
                ? 'border-blue-500 bg-blue-50 text-blue-700'
                : 'border-gray-200 text-gray-600 hover:bg-gray-50'
            }`}
          >
            {f.label} <span className="text-gray-400">({counts[f.key]})</span>
          </button>
        ))}
      </div>
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              <th className="text-left py-3 px-4 font-medium text-gray-500">{t.surveyTabs.anonCode}</th>
              {isAdmin && <th className="text-left py-3 px-4 font-medium text-gray-500">{t.surveyTabs.email}</th>}
              <th className="text-left py-3 px-4 font-medium text-gray-500">{t.surveyTabs.submitted}</th>
              <th className="text-left py-3 px-4 font-medium text-gray-500">{t.surveyTabs.member}</th>
              <th className="py-3 px-4 w-8" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {visible.length === 0 && (
              <tr>
                <td colSpan={isAdmin ? 5 : 4} className="py-8 text-center text-sm text-gray-400">
                  {t.surveyTabs.noRespondents}
                </td>
              </tr>
            )}
            {visible.map(r => {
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
                  {isAdmin && <td className="py-3 px-4 text-gray-500">{priv?.email ?? '—'}</td>}
                  <td className="py-3 px-4 text-gray-500">{shortDate(r.submitted_at, lang)}</td>
                  <td className="py-3 px-4 text-gray-500">
                    {r.is_member
                      ? '✓'
                      : wantsToJoin(r.id)
                        ? <span className="inline-block text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">{t.surveyTabs.wantsMembership}</span>
                        : '—'}
                  </td>
                  <td className="py-3 px-4 text-center text-gray-400">
                    <span className={`inline-block transition-transform duration-150 ${isOpen ? 'rotate-180' : ''}`}>▾</span>
                  </td>
                </tr>,
                isOpen && (
                  <tr key={`${r.id}-exp`}>
                    <td colSpan={isAdmin ? 5 : 4} className="bg-blue-50 border-t border-blue-100 px-4 py-5">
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
                            const text = formatAnswerCell(rows)
                            if (!text) return null
                            return (
                              <div key={q.key}>
                                <p className="text-xs font-medium text-gray-500 mb-0.5">{q.label}</p>
                                <p className="text-sm text-gray-900">{text}</p>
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
    </div>
  )
}
