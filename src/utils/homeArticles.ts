import type { MarketId } from '../data/appStore'
import type { Market } from '../data/marketCatalog'
import type { DataPoint } from '../types/chart'
import type { FriendBuy } from '../types/discovery'

export type HomeArticleCategory = 'GLOBAL' | 'CULTURE' | 'VIRAL' | 'PLATFORM'

export type HomeArticle = {
  id: string
  category: HomeArticleCategory
  title: string
  lede: string
  body: string[]
  author: string
  authorHandle: string
  /** Seeded likes on this home-feed thesis post. */
  likes: number
  timeAgo: string
  readMinutes: number
  thumbnailUrl?: string
  marketId: MarketId
  marketName: string
  /** Live market strip only — not used in article body copy. */
  yesOdds: number
  noOdds: number
  chart: DataPoint[]
  timeLeftLabel: string
  friendBuys: FriendBuy[]
  volume24h: number
  volume: number
  /** Discovery clip thumbnails for the related market. */
  previews: Array<{ id: string; thumbnailUrl: string; sourceUrl?: string; volume: number }>
}

const AUTHORS = [
  { name: 'ClipQueen', handle: 'ClipQueen' },
  { name: 'NovaTape', handle: 'NovaTape' },
  { name: 'ViralVince', handle: 'ViralVince' },
  { name: 'DeskWhale', handle: 'DeskWhale' }
] as const

const seedArticleLikes = (articleId: string) => {
  const n = articleId.split('').reduce((h, c) => (Math.imul(h, 33) + c.charCodeAt(0)) | 0, 11)
  return 42 + (Math.abs(n) % 360)
}

const CATEGORIES: HomeArticleCategory[] = ['GLOBAL', 'CULTURE', 'VIRAL', 'PLATFORM']
const TIMES = ['2h ago', '4h ago', '6h ago', '8h ago']

const trendLabel = (marketName: string) => {
  const words = marketName.trim().split(/\s+/).filter(Boolean)
  if (words.length <= 4) return marketName
  return words.slice(0, 4).join(' ')
}

const buildTitle = (marketName: string, index: number) => {
  const trend = trendLabel(marketName)
  const first = marketName.split(/\s+/)[0] ?? 'This'
  const titles = [
    `Why “${trend}” has real staying power`,
    `The thesis behind ${first} going mainstream`,
    `What the ${first.toLowerCase()} moment says about attention`,
    `A closer look at why ${trend} keeps spreading`
  ]
  return titles[index % titles.length]
}

/**
 * Informational thesis copy: virality, mentions, exposure — never live prices/odds.
 */
const buildBody = (marketName: string, category: HomeArticleCategory): string[] => {
  const trend = trendLabel(marketName)
  const full = marketName.length > 56 ? `${marketName.slice(0, 56)}…` : marketName

  const lens =
    category === 'GLOBAL'
      ? `Cross-region mentions are the tell. Once a clip stops living in one language pocket and starts getting referenced in unrelated feeds, the distribution surface compounds — replies in new locales, local creators attaching their own context, and secondary posts that never cite the original but still recycle the beat.`
      : category === 'CULTURE'
        ? `Culture loops matter more than raw view spikes. Stitches, reaction stacks, and “explain this” posts turn a single moment into a format. When people start quoting the vibe without linking the source, the idea has left the clip and entered the meme layer — that is usually where longevity lives.`
        : category === 'VIRAL'
          ? `Share velocity and comment density are cleaner signals than vanity view counts. A trend that gets argued about, remixed, and dropped into group chats is collecting social proof. Exposure here is not one algorithm push — it is repeated resurfacing across different audiences.`
          : `Platform mechanics amplify what already travels. For-you placements, search autocomplete, and “related” shelves can keep a topic warm after the first wave. The durable bets are trends that survive more than one surface: short video, screenshots, and conversation outside the original app.`

  return [
    `“${full}” is not interesting because it is loud for a day — it is interesting because the attention pattern looks transferable.`,
    lens,
    `Mentions are doing real work. Watch for the shift from “have you seen this?” to “this is what people mean when they say…”. That naming moment is when a clip becomes a reference, and references travel farther than the original media.`,
    `Exposure quality beats exposure size. A mid-tier creator explaining the trend to a new niche often matters more than another round of the same audience. Fresh contexts — sports fans, finance meme pages, regional humor accounts — are how a moment escapes its first cluster.`,
    `So the informational case for treating “${trend}” as a serious virality thesis is simple: durable formats, expanding mention graphs, and distribution that is not trapped on a single feed. If those three keep lining up, the trend still has runway.`
  ]
}

/** Build home-feed articles from top markets (connected stories, not generic filler). */
export const buildHomeArticles = (markets: Market[], limit = 4): HomeArticle[] =>
  markets.slice(0, limit).map((m, i) => {
    const category = CATEGORIES[i % CATEGORIES.length]
    const author = AUTHORS[i % AUTHORS.length]
    const title = buildTitle(m.name, i)
    const body = buildBody(m.name, category)
    return {
      id: `article-${m.id}`,
      category,
      title,
      lede: body[0],
      body,
      author: author.name,
      authorHandle: author.handle,
      likes: seedArticleLikes(`article-${m.id}`),
      timeAgo: TIMES[i % TIMES.length],
      readMinutes: 2 + (i % 3),
      thumbnailUrl: m.previews[0]?.thumbnailUrl,
      marketId: m.id,
      marketName: m.name,
      yesOdds: m.yesOdds,
      noOdds: m.noOdds,
      chart:
        m.chart.length > 1
          ? m.chart
          : [
              { timestamp: Date.now() - 60_000, value: m.yesOdds },
              { timestamp: Date.now(), value: m.yesOdds }
            ],
      timeLeftLabel: m.timeLeftLabel,
      friendBuys: m.friendBuys ?? [],
      volume24h: m.volume24h,
      volume: m.volume,
      previews: m.previews.slice(0, 5).map((p) => ({
        id: p.id,
        thumbnailUrl: p.thumbnailUrl,
        sourceUrl: p.sourceUrl,
        volume: p.volume
      }))
    }
  })
