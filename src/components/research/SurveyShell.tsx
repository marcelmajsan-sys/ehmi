'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useLang } from '@/lib/lang-context'
import type { Survey } from '@/lib/survey-types'

type Props = {
  survey: Survey
  role: 'admin' | 'partner'
  allSurveys: Survey[]
  hasRatings: boolean
  children: React.ReactNode
}

export function SurveyShell({ survey, role, allSurveys, hasRatings, children }: Props) {
  const { t } = useLang()
  const pathname = usePathname()
  const router = useRouter()
  const base = `/istrazivanja/${survey.year}/${survey.slug}`

  const tabs = [
    { href: base, label: t.surveyTabs.overview },
    ...(hasRatings ? [{ href: `${base}/ocjene`, label: t.surveyTabs.ratings }] : []),
    { href: `${base}/pitanja`, label: t.surveyTabs.questions },
    // "Pojedinačni odgovori" surfaces respondent-level PII — admin only.
    ...(role === 'admin' ? [{ href: `${base}/odgovori`, label: t.surveyTabs.respondents }] : []),
    { href: `${base}/istrazi`, label: t.surveyTabs.explore },
  ]

  const byYear: Record<number, Survey[]> = {}
  for (const s of allSurveys) (byYear[s.year] ??= []).push(s)
  const years = Object.keys(byYear).map(Number).sort((a, b) => b - a)

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {/* Breadcrumb + switcher */}
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div className="flex items-center gap-1.5 text-sm text-gray-500">
          <Link href="/" className="hover:text-gray-900 transition-colors">{t.surveyTabs.breadcrumbRoot}</Link>
          <span>›</span>
          <span>{survey.year}</span>
          <span>›</span>
          <span className="text-gray-900 font-medium">{survey.title}</span>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={survey.slug}
            onChange={e => {
              const target = allSurveys.find(s => s.slug === e.target.value)
              if (target) router.push(`/istrazivanja/${target.year}/${target.slug}`)
            }}
            aria-label={t.surveyTabs.switchSurvey}
            className="text-sm border border-gray-300 rounded-lg px-3 py-1.5 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            {years.map(y => (
              <optgroup key={y} label={String(y)}>
                {byYear[y].map(s => (
                  <option key={s.slug} value={s.slug}>{s.title}</option>
                ))}
              </optgroup>
            ))}
          </select>
          {role === 'admin' && (
            <a
              href={`/api/surveys/${survey.slug}/export`}
              className="text-sm border border-gray-300 rounded-lg px-3 py-1.5 bg-white text-gray-700 hover:border-blue-300 hover:bg-blue-50 transition-colors whitespace-nowrap"
            >
              {t.surveyTabs.exportAdmin}
            </a>
          )}
        </div>
      </div>

      {role === 'partner' && (
        <div className="mb-4 px-4 py-2.5 bg-blue-50 border border-blue-100 rounded-lg text-sm text-blue-700">
          {t.surveyTabs.partnerBanner}
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 mb-6 border-b border-gray-200 overflow-x-auto">
        {tabs.map(tab => {
          const active = tab.href === base ? pathname === base : pathname.startsWith(tab.href)
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`px-3.5 py-2 text-sm font-medium border-b-2 -mb-px whitespace-nowrap transition-colors ${
                active ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              {tab.label}
            </Link>
          )
        })}
      </div>

      {children}
    </div>
  )
}
