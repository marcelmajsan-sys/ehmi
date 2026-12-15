'use client'

import { useLang } from '@/lib/lang-context'
import type { CourierRating } from '@/lib/survey-types'

type Props = {
  ratings: CourierRating[]
  minSharePct?: number
}

export function CourierRatingsTable({ ratings, minSharePct = 20 }: Props) {
  const { t } = useLang()

  if (ratings.length === 0) {
    return <p className="text-sm text-gray-400 py-6 text-center">{t.surveyTabs.noRatings}</p>
  }

  // Union of sub-score columns, in first-seen order (stable across rows since
  // the import always writes the same segment order per rating_group answer).
  const subKeys: string[] = []
  for (const r of ratings) for (const k of Object.keys(r.avgBySubKey)) if (!subKeys.includes(k)) subKeys.push(k)

  return (
    <div>
      <p className="text-xs text-gray-400 mb-3">{t.surveyTabs.minShareNotice(minSharePct)}</p>
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200">
              <th className="text-left py-2 pr-6 font-medium text-gray-500 whitespace-nowrap">Dostavna služba</th>
              <th className="text-right py-2 pr-6 font-medium text-gray-500 whitespace-nowrap">n</th>
              {subKeys.map(k => (
                <th key={k} className="text-right py-2 pr-6 font-medium text-gray-500 whitespace-nowrap capitalize">{k}</th>
              ))}
              <th className="text-right py-2 pr-2 font-medium text-gray-500 whitespace-nowrap">Prosjek</th>
            </tr>
          </thead>
          <tbody>
            {ratings.map(r => (
              <tr key={r.questionKey} className="border-b border-gray-100 last:border-0">
                <td className="py-2 pr-6 font-medium text-gray-900 whitespace-nowrap">
                  {r.courier}
                  {r.avgOverall >= 8 && (
                    <span className="ml-2 inline-block text-xs font-semibold px-2 py-0.5 rounded-full bg-green-100 text-green-700">
                      {t.surveyTabs.highAvgBadge}
                    </span>
                  )}
                </td>
                <td className={`py-2 pr-6 text-right tabular-nums ${r.n < 10 ? 'text-orange-600 font-medium' : 'text-gray-700'}`}>
                  {r.n}
                  {r.n < 10 && <span className="ml-1 text-xs">({t.surveyTabs.lowSample})</span>}
                </td>
                {subKeys.map(k => (
                  <td key={k} className="py-2 pr-6 text-right tabular-nums text-gray-700">
                    {r.avgBySubKey[k] ?? '—'}
                  </td>
                ))}
                <td className="py-2 pr-2 text-right tabular-nums font-semibold text-gray-900">{r.avgOverall}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
