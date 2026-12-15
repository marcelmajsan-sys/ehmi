import { revalidatePath } from 'next/cache'
import { getCurrentUser } from '@/lib/auth'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { PartnerAccessContent } from '@/components/admin/PartnerAccessContent'
import type { Survey } from '@/lib/surveys'

export type PartnerUser = { user_id: string; email: string }

async function setAccess(surveyId: string, partnerId: string, enabled: boolean) {
  'use server'
  const current = await getCurrentUser()
  if (!current || current.role !== 'admin') return { error: 'forbidden' }

  if (enabled) {
    const { error } = await supabaseAdmin.from('survey_partners').upsert({ survey_id: surveyId, partner_id: partnerId })
    if (error) return { error: error.message }
  } else {
    const { error } = await supabaseAdmin.from('survey_partners').delete().match({ survey_id: surveyId, partner_id: partnerId })
    if (error) return { error: error.message }
  }

  revalidatePath('/admin/surveys/partners')
}

export default async function PartnerAccessPage() {
  const [{ data: surveys }, { data: partners }, { data: grants }] = await Promise.all([
    supabaseAdmin.from('surveys').select('*').order('year', { ascending: false }).order('edition', { ascending: true }),
    supabaseAdmin.from('app_users').select('user_id, email').eq('role', 'partner').order('email'),
    supabaseAdmin.from('survey_partners').select('survey_id, partner_id'),
  ])

  return (
    <PartnerAccessContent
      surveys={(surveys ?? []) as Survey[]}
      partners={(partners ?? []) as PartnerUser[]}
      grants={(grants ?? []) as { survey_id: string; partner_id: string }[]}
      setAccess={setAccess}
    />
  )
}
