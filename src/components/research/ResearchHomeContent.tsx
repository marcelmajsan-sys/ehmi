'use client'

import Link from 'next/link'
import { useLang } from '@/lib/lang-context'
import type { Survey } from '@/lib/survey-types'

const STATUS_STYLE: Record<Survey['status'], string> = {
  draft: 'bg-gray-100 text-gray-600',
  collecting: 'bg-amber-100 text-amber-700',
  published: 'bg-green-100 text-green-700',
  archived: 'bg-gray-100 text-gray-500',
}

function shortDate(iso: string | null, lang: string): string {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString(lang === 'en' ? 'en-GB' : 'hr-HR', { day: '2-digit', month: 'short' })
}

type Props = {
  years: number[]
  selectedYear: number | null
  surveysByYear: Record<number, Survey[]>
  role: 'admin' | 'partner'
  isAuthenticated: boolean
  firstSurveyHref: string | null
}

export function ResearchHomeContent({ years, selectedYear, surveysByYear, role, isAuthenticated, firstSurveyHref }: Props) {
  const { t, lang } = useLang()
  const isAdmin = role === 'admin'
  const surveys = selectedYear ? (surveysByYear[selectedYear] ?? []) : []

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">{t.research.heading}</h1>
      <p className="text-gray-500 mb-6 text-sm">{t.research.subtitle}</p>

      {years.length > 1 && (
        <div className="flex gap-1 mb-6 border-b border-gray-200">
          {years.map(y => (
            <Link
              key={y}
              href={`/?godina=${y}`}
              className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
                y === selectedYear
                  ? 'border-blue-600 text-blue-700'
                  : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              {y}
              <span className="ml-1.5 text-xs text-gray-400">({surveysByYear[y]?.length ?? 0})</span>
            </Link>
          ))}
        </div>
      )}

      {surveys.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-10 text-center text-gray-500">
          <p className="mb-2">{t.research.empty}</p>
          {isAdmin && <p className="text-sm text-gray-400">{t.research.emptyAdminHint}</p>}
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-5 mb-8">
          {surveys.map(s => (
            <div key={s.id} className="bg-white rounded-xl border border-gray-200 p-6 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-xs font-semibold text-gray-400 uppercase tracking-wide">
                  {t.research.edition(s.edition)}
                </span>
                <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${STATUS_STYLE[s.status]}`}>
                  {t.research.status[s.status]}
                </span>
              </div>
              <h2 className="text-lg font-bold text-gray-900 mb-1.5">{s.title}</h2>
              {s.description && <p className="text-sm text-gray-500 mb-3 flex-1">{s.description}</p>}

              <div className="flex flex-wrap gap-1.5 mb-4">
                {s.topics.map(top => (
                  <span key={top} className="text-xs bg-gray-50 text-gray-600 border border-gray-200 rounded-full px-2.5 py-0.5">
                    {top}
                  </span>
                ))}
              </div>

              <div className="flex items-center justify-between text-xs text-gray-400 mb-4">
                <span>{t.research.responses(s.response_count)}</span>
                {s.period_start && s.period_end && (
                  <span>{shortDate(s.period_start, lang)} – {shortDate(s.period_end, lang)}</span>
                )}
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className={`text-xs font-medium ${isAdmin ? 'text-blue-700' : 'text-gray-500'}`}>
                  {isAdmin ? t.research.accessFull : t.research.accessAnon}
                </span>
                <Link
                  href={isAuthenticated ? `/istrazivanja/${s.year}/${s.slug}` : '/login'}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors shrink-0"
                >
                  {t.research.openResults}
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}

      {isAdmin && (
        <div className="grid sm:grid-cols-2 gap-4 mb-8">
          <div className="bg-white rounded-xl border border-dashed border-gray-300 p-5">
            <p className="text-sm font-semibold text-gray-900 mb-1">{t.research.addSurvey}</p>
            <p className="text-xs text-gray-500">{t.research.addSurveyHint}</p>
          </div>
          <Link
            href="/admin/surveys/partners"
            className="bg-white rounded-xl border border-gray-200 p-5 hover:border-blue-300 hover:bg-blue-50/40 transition-colors flex items-center justify-between"
          >
            <span className="text-sm font-semibold text-gray-900">{t.research.partnersAccess}</span>
            <span className="text-gray-400">→</span>
          </Link>
        </div>
      )}

      <div className="flex flex-wrap gap-3 text-sm">
        <span className="px-4 py-2 rounded-lg border border-gray-200 text-gray-400 bg-gray-50 cursor-not-allowed">
          {t.research.compareAcrossYears} · {t.research.soon}
        </span>
        {firstSurveyHref && (
          <Link
            href={isAuthenticated ? firstSurveyHref : '/login'}
            className="px-4 py-2 rounded-lg border border-gray-200 text-gray-700 bg-white hover:border-blue-300 hover:bg-blue-50 transition-colors"
          >
            {t.research.exploreAi}
          </Link>
        )}
      </div>
    </div>
  )
}
