import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { ChevronRight, Send, X } from 'lucide-react'
import type { MarketId } from '../data/appStore'
import type { HomeArticle } from '../utils/homeArticles'
import { onAvatarError, resolveProfileAvatar } from '../utils/avatarUrl'
import { getDisplayThumbnailUrl } from '../utils/thumbnailProxy'
import { BatchPreviewCards } from './discovery/BatchPreviewCards'
import { DiscoverySparkline } from './discovery/DiscoverySparkline'
import { FriendBuysChip } from './discovery/FriendBuysChip'
import { formatCompactUsd } from '../utils/formatCompact'
import './HomeArticleReader.css'

type HomeArticleReaderProps = {
  article: HomeArticle | null
  articles?: HomeArticle[]
  onSelectArticle?: (article: HomeArticle) => void
  onClose: () => void
  onOpenMarket?: (marketId: MarketId) => void
  onViewProfile?: (handle: string) => void
}

const HomeArticleReader = ({
  article,
  articles = [],
  onSelectArticle,
  onClose,
  onOpenMarket,
  onViewProfile
}: HomeArticleReaderProps) => {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [isScrolled, setIsScrolled] = useState(false)

  useEffect(() => {
    if (!article) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [article, onClose])

  useEffect(() => {
    setIsScrolled(false)
    if (scrollRef.current) scrollRef.current.scrollTop = 0
  }, [article?.id])

  const onArticleScroll = () => {
    const top = scrollRef.current?.scrollTop ?? 0
    setIsScrolled(top > 6)
  }

  const openMarket = () => {
    if (!article) return
    onClose()
    onOpenMarket?.(article.marketId)
  }

  const shareArticle = async () => {
    if (!article) return
    const text = `${article.title}\n\n${article.lede}`
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title: article.title, text })
        return
      }
      await navigator.clipboard.writeText(text)
    } catch {
      /* user cancelled or share unavailable */
    }
  }

  const firstValue = article?.chart[0]?.value ?? article?.yesOdds ?? 0
  const lastValue =
    article?.chart[article.chart.length - 1]?.value ?? article?.yesOdds ?? 0
  const priceChange = lastValue - firstValue

  return createPortal(
    <AnimatePresence>
      {article ? (
        <motion.div
          key="article-reader-backdrop"
          className="home-article-reader-backdrop"
          role="presentation"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
        >
          <motion.div
            className={`home-article-reader-shell${articles.length > 1 ? ' has-rail' : ''}`}
            initial={{ opacity: 0, y: 28, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
          >
            {articles.length > 1 ? (
              <aside className="home-article-reader-rail" aria-label="Articles">
                <div className="home-article-reader-rail-head">Articles</div>
                <div className="home-article-reader-rail-list" role="listbox" aria-label="Select article">
                  {articles.map((item) => {
                    const active = item.id === article.id
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={active}
                        className={`home-article-reader-rail-item${active ? ' is-active' : ''}`}
                        onClick={() => onSelectArticle?.(item)}
                      >
                        <img
                          src={getDisplayThumbnailUrl(
                            item.thumbnailUrl ?? item.previews[0]?.thumbnailUrl
                          )}
                          alt=""
                          className="home-article-reader-rail-thumb"
                        />
                        <span className="home-article-reader-rail-copy">
                          <span className="home-article-reader-rail-tag">{item.category}</span>
                          <span className="home-article-reader-rail-title">{item.title}</span>
                          <span className="home-article-reader-rail-meta">
                            {item.timeAgo} · {item.readMinutes} min
                          </span>
                        </span>
                      </button>
                    )
                  })}
                </div>
              </aside>
            ) : null}

            <article
              className="home-article-reader"
              role="dialog"
              aria-modal="true"
              aria-label={article.title}
            >
            <header className="home-article-reader-hero">
              <img
                src={getDisplayThumbnailUrl(
                  article.thumbnailUrl ?? article.previews[0]?.thumbnailUrl
                )}
                alt=""
                className="home-article-reader-hero-img"
              />
              <div className="home-article-reader-hero-shade" aria-hidden />
              <button
                type="button"
                className="home-article-reader-close"
                onClick={onClose}
                aria-label="Close article"
              >
                <X size={18} strokeWidth={2.25} />
              </button>
              <div className="home-article-reader-hero-meta">
                <span className="home-article-reader-tag">{article.category}</span>
                <span className="home-article-reader-meta-dot" aria-hidden>
                  ·
                </span>
                <span>
                  {article.timeAgo} · {article.readMinutes} min read
                </span>
              </div>
              <h2 className="home-article-reader-title">{article.title}</h2>
              <div className="home-article-reader-byline">
                <button
                  type="button"
                  className="home-article-reader-author"
                  onClick={() => onViewProfile?.(article.authorHandle)}
                >
                  <img
                    src={resolveProfileAvatar(article.authorHandle)}
                    alt=""
                    className="home-article-reader-author-avatar"
                    onError={onAvatarError}
                  />
                  <span className="home-article-reader-author-name">{article.authorHandle}</span>
                </button>
                <button
                  type="button"
                  className="home-article-reader-share"
                  onClick={shareArticle}
                  aria-label="Share article"
                  title="Share"
                >
                  <Send size={18} strokeWidth={2.2} aria-hidden />
                </button>
              </div>
            </header>

            <div className="home-article-reader-article">
              <div
                className={`home-article-reader-scroll-fade${isScrolled ? ' is-visible' : ''}`}
                aria-hidden
              />
              <div
                ref={scrollRef}
                className="home-article-reader-scroll"
                onScroll={onArticleScroll}
              >
                <p className="home-article-reader-lede">{article.lede}</p>
                <div className="home-article-reader-body">
                  {article.body.slice(1).map((para, i) => (
                    <p key={i} className="home-article-reader-p">
                      {para}
                    </p>
                  ))}
                </div>
              </div>
            </div>

            <footer className="home-article-reader-footer">
              <div className="home-article-reader-market-card">
                {/* 1 — discovery-sized thumbnail stack */}
                <div className="home-article-reader-col home-article-reader-col--thumbs">
                  {article.previews.length > 0 ? (
                    <BatchPreviewCards items={article.previews} interactive={false} />
                  ) : null}
                </div>

                {/* 2 — title + stats stack */}
                <div className="home-article-reader-col home-article-reader-col--info">
                  <button
                    type="button"
                    className="home-article-reader-market-head"
                    onClick={openMarket}
                    aria-label={`Open market ${article.marketName}`}
                  >
                    <span className="home-article-reader-market-label">Related market</span>
                    <span className="home-article-reader-market-name">{article.marketName}</span>
                    <span className="home-article-reader-market-expiry">
                      {article.timeLeftLabel} left
                    </span>
                  </button>
                  <div className="home-article-reader-friends">
                    <FriendBuysChip buys={article.friendBuys} onViewProfile={onViewProfile} />
                  </div>
                </div>

                {/* 3 — discovery spark + price block */}
                <div className="home-article-reader-col home-article-reader-col--metrics">
                  <div className="home-article-reader-spark">
                    <DiscoverySparkline data={article.chart} />
                  </div>
                  <div className="discovery-price-block">
                    <div className="discovery-price-main">
                      {article.yesOdds.toFixed(1)}¢
                    </div>
                    <div
                      className={`discovery-price-change ${priceChange >= 0 ? 'positive' : 'negative'}`}
                    >
                      {priceChange >= 0 ? '+' : ''}
                      {priceChange.toFixed(1)}¢
                    </div>
                    <div className="discovery-price-line">
                      <div
                        className="discovery-price-fill"
                        style={{ width: `${article.yesOdds}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* 4 — volume (discovery-style) */}
                <div className="home-article-reader-col home-article-reader-col--vol">
                  <div className="home-article-reader-vol-main">
                    {formatCompactUsd(article.volume24h)}
                  </div>
                  <div className="home-article-reader-vol-sub">24h vol</div>
                </div>

                {/* 5 — slim side chevron CTA */}
                <button
                  type="button"
                  className="home-article-reader-cta"
                  onClick={openMarket}
                  aria-label="Trade this market"
                  title="Trade"
                >
                  <ChevronRight size={18} strokeWidth={2.6} aria-hidden />
                </button>
              </div>
            </footer>
            </article>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body
  )
}

export default HomeArticleReader
