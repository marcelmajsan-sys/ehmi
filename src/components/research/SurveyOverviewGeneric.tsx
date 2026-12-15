'use client'

import { useLang } from '@/lib/lang-context'
import { KpiCard } from '@/components/KpiCard'
import { CourierRatingsTable } from '@/components/research/CourierRatingsTable'
import { QuestionDistributionGrid } from '@/components/research/QuestionDistributionGrid'
import type { AggMap, CourierRating, Survey, SurveyQuestion } from '@/lib/survey-types'

type Props = {
  survey: Survey
  questions: SurveyQuestion[]
  aggregates: AggMap
  ratings: CourierRating[]
  totalRespondents: number
}

// Curated "Key distributions" per survey — an explicit, ordered list of
// question keys shown on the overview instead of the default "first 6 by
// position". Surveys without an entry fall back to that default.
const FEATURED_OVERVIEW_KEYS: Record<string, string[]> = {
  'logistika-dostava-2026': [
    'q05_koju_dostavnu_sluzbu_koristite',
    'q00_koliko_paketa_prosjecno_dnevno_otpremate',
    'q01_kako_isporucujete_proizvode_narucene_preko_vaseg_webshopa',
    'q03_koji_postotak_vasih_kupaca_zavrsi_kupovinu_uz_preuzimanje_r',
    'q08_koliko_paketa_saljete_u_inozemstvo_na_dnevnoj_bazi',
    'q19_koja_je_prosjecna_cijena_koju_placate_za_door_to_door_dosta',
  ],
}

function shortDate(iso: string | null, lang: string): string {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString(lang === 'en' ? 'en-GB' : 'hr-HR', { day: '2-digit', month: 'short', year: 'numeric' })
}

export function SurveyOverviewGeneric({ survey, questions, aggregates, ratings, totalRespondents }: Props) {
  const { lang } = useLang()
  const isEn = lang === 'en'
  const topRating = ratings[0]

  return (
    <div>
      {survey.description && <p className="text-gray-600 mb-6 max-w-3xl">{survey.description}</p>}

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <KpiCard label={isEn ? 'Respondents' : 'Ispitanika'} value={String(totalRespondents)} />
        <KpiCard
          label={isEn ? 'Period' : 'Razdoblje'}
          value={survey.period_start && survey.period_end
            ? `${shortDate(survey.period_start, lang)} – ${shortDate(survey.period_end, lang)}`
            : '—'}
        />
        <KpiCard label={isEn ? 'Questions' : 'Pitanja'} value={String(questions.length)} />
        {topRating && (
          <KpiCard
            label={isEn ? 'Top-rated courier' : 'Najbolje ocijenjena služba'}
            value={topRating.courier}
            sub={`${isEn ? 'avg.' : 'prosjek'} ${topRating.avgOverall} (n=${topRating.n})`}
          />
        )}
      </div>

      {ratings.length > 0 && (
        <section className="bg-white rounded-xl border border-gray-200 p-6 mb-8">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            {isEn ? 'Courier ratings' : 'Ocjene dostavnih službi'}
          </h2>
          <CourierRatingsTable ratings={ratings} />
        </section>
      )}

      <section>
        <h2 className="text-lg font-semibold text-gray-900 mb-4">
          {isEn ? 'Key distributions' : 'Ključne raspodjele'}
        </h2>
        <QuestionDistributionGrid
          questions={questions}
          aggregates={aggregates}
          limit={6}
          featuredKeys={FEATURED_OVERVIEW_KEYS[survey.slug]}
        />
      </section>
    </div>
  )
}
