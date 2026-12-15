'use client'

import { useMemo, useState, useTransition } from 'react'
import { useLang } from '@/lib/lang-context'
import type { Survey } from '@/lib/survey-types'
import type { PartnerUser } from '@/app/admin/surveys/partners/page'

type Props = {
  surveys: Survey[]
  partners: PartnerUser[]
  grants: { survey_id: string; partner_id: string }[]
  setAccess: (surveyId: string, partnerId: string, enabled: boolean) => Promise<{ error: string } | undefined>
}

export function PartnerAccessContent({ surveys, partners, grants, setAccess }: Props) {
  const { lang } = useLang()
  const isEn = lang === 'en'
  const [, startTransition] = useTransition()
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState('')

  const grantSet = useMemo(
    () => new Set(grants.map(g => `${g.survey_id}:${g.partner_id}`)),
    [grants]
  )
  const [optimistic, setOptimistic] = useState<Set<string>>(grantSet)

  function toggle(surveyId: string, partnerId: string) {
    const key = `${surveyId}:${partnerId}`
    const next = optimistic.has(key)
    setError('')
    setPending(key)
    setOptimistic(prev => {
      const copy = new Set(prev)
      if (next) copy.delete(key); else copy.add(key)
      return copy
    })
    startTransition(async () => {
      const result = await setAccess(surveyId, partnerId, !next)
      if (result?.error) {
        setError(result.error)
        setOptimistic(prev => {
          const copy = new Set(prev)
          if (next) copy.add(key); else copy.delete(key)
          return copy
        })
      }
      setPending(null)
    })
  }

  if (partners.length === 0) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <h1 className="text-2xl font-bold text-gray-900 mb-1">{isEn ? 'Partners & access' : 'Partneri i pristup'}</h1>
        <p className="text-gray-500 text-sm">
          {isEn ? 'No partner accounts yet — create one in Settings.' : 'Još nema partnerskih računa — kreiraj ga u Postavkama.'}
        </p>
      </div>
    )
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">{isEn ? 'Partners & access' : 'Partneri i pristup'}</h1>
      <p className="text-gray-500 mb-6 text-sm">
        {isEn ? 'Choose which research each partner can see.' : 'Odaberi koja istraživanja pojedini partner smije vidjeti.'}
      </p>

      {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-4">{error}</p>}

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="text-left py-3 px-4 font-medium text-gray-500">{isEn ? 'Partner' : 'Partner'}</th>
                {surveys.map(s => (
                  <th key={s.id} className="text-center py-3 px-4 font-medium text-gray-500 whitespace-nowrap">
                    {s.year} · {s.title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {partners.map(p => (
                <tr key={p.user_id}>
                  <td className="py-3 px-4 font-medium text-gray-900 whitespace-nowrap">{p.email}</td>
                  {surveys.map(s => {
                    const key = `${s.id}:${p.user_id}`
                    const checked = optimistic.has(key)
                    return (
                      <td key={s.id} className="py-3 px-4 text-center">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={pending === key}
                          onChange={() => toggle(s.id, p.user_id)}
                          className="w-4 h-4 accent-blue-600 cursor-pointer disabled:opacity-50"
                        />
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
