import type { Metadata } from 'next'
import { PROJECT } from '@/lib/config'
import { BotView } from './BotView'

type Props = { params: Promise<{ label: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { label } = await params
  return { title: `${label}.${PROJECT} | DegenBot` }
}

export default async function BotPage({ params }: Props) {
  const { label } = await params
  return <BotView label={label.toLowerCase()} />
}
