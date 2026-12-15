import { SurveyExploreContent } from '@/components/research/SurveyExploreContent'

export default async function SurveyExplorePage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  return <SurveyExploreContent slug={slug} />
}
