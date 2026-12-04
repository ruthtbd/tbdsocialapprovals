'use client'

// Client-facing pipeline view at /pipeline/<slug>. Gated by a magic-link login
// (same flow as reviewers). Admins see everything; non-admins must be on the
// pipeline's viewer list. Reads come direct from Supabase — RLS enforces access.

import { use, useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'

type Status = 'brief' | 'progress' | 'approval' | 'done'
type Item = {
  id: string
  title: string
  status: Status
  post_date: string | null
  build_deadline: string | null
  platform: string[]
  owner: string
  notes: string | null
}
type Pipeline = { id: string; slug: string; title: string; client_name: string | null; accent: string | null }
type Reference = { id: string; label: string; url: string; category: string | null; notes: string | null; position: number }
type CampaignPost = {
  id: string
  caption: string | null
  scheduled_date: string | null
  status: string | null
  campaign_title: string
  assets: { id: string; file_url: string; thumbnail_url: string | null; file_type: string }[]
}

const STATUS: Record<Status, { label: string; dot: string; bg: string; border: string; text: string }> = {
  brief:    { label: 'To brief',     dot: '#3b82f6', bg: '#3b82f615', border: '#3b82f640', text: '#1e40af' },
  progress: { label: 'In progress',  dot: '#eab308', bg: '#eab30815', border: '#eab30840', text: '#854d0e' },
  approval: { label: 'Out for approval', dot: '#f6a7d7', bg: '#f6a7d715', border: '#f6a7d760', text: '#9d174d' },
  done:     { label: 'Created',      dot: '#10b981', bg: '#10b98115', border: '#10b98140', text: '#065f46' },
}

const PINK = '#f6a7d7'

function todayIso() { return new Date().toISOString().slice(0, 10) }
function startOfMonth(y: number, m: number) { return new Date(y, m, 1) }
function monthName(d: Date) { return d.toLocaleDateString('en-AU', { month: 'long', year: 'numeric' }) }
function formatShort(d: string | null) {
  if (!d) return null
  return new Date(d + 'T00:00:00').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' })
}

export default function PipelinePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const [userEmail, setUserEmail] = useState<string | null>(null)
  const [authChecked, setAuthChecked] = useState(false)
  const [pipeline, setPipeline] = useState<Pipeline | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [references, setReferences] = useState<Reference[]>([])
  const [campaignPosts, setCampaignPosts] = useState<CampaignPost[]>([])
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<'plan' | 'grid' | 'vibes'>('plan')
  const [view, setView] = useState<'cal' | 'list'>('cal')
  const [cursor, setCursor] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() } })
  const [dayDetail, setDayDetail] = useState<string | null>(null)
  const [detail, setDetail] = useState<Item | null>(null)

  // magic-link form state
  const [email, setEmail] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [loginError, setLoginError] = useState<string | null>(null)

  useEffect(() => {
    let ignore = false
    async function load() {
      const { data: s } = await supabase.auth.getSession()
      if (ignore) return
      const em = s.session?.user?.email?.toLowerCase() || null
      setUserEmail(em)
      setAuthChecked(true)
      if (!em) return
      // Fetch pipeline + items + refs. RLS filters by admin/viewer membership.
      const { data: p, error: pErr } = await supabase
        .from('pipelines')
        .select('id, slug, title, client_name, accent')
        .eq('slug', slug)
        .maybeSingle()
      if (pErr || !p) { setError('You don\'t have access to this pipeline.'); return }
      setPipeline(p)
      const [{ data: its }, { data: refs }] = await Promise.all([
        supabase.from('pipeline_items')
          .select('id, title, status, post_date, build_deadline, platform, owner, notes')
          .eq('pipeline_id', p.id)
          .order('post_date', { ascending: true, nullsFirst: false }),
        supabase.from('pipeline_references')
          .select('id, label, url, category, notes, position')
          .eq('pipeline_id', p.id)
          .order('position', { ascending: true }),
      ])
      setItems(its || [])
      setReferences(refs || [])
      // Also pull approved campaign posts tagged for this pipeline (via server API,
      // since reviewer-scoped RLS on `posts` would otherwise hide them from pipeline viewers)
      try {
        const r = await fetch(`/api/pipeline-feed?slug=${encodeURIComponent(slug)}`)
        if (r.ok) {
          const body = await r.json()
          setCampaignPosts(body.posts || [])
        }
      } catch { /* non-fatal — grid/calendar just won't show campaign thumbnails */ }
    }
    load()
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => { if (session) load() })
    return () => { ignore = true; sub.subscription.unsubscribe() }
  }, [slug])

  async function sendLink(e: React.FormEvent) {
    e.preventDefault()
    setLoginError(null); setSending(true)
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: {
        shouldCreateUser: true,
        emailRedirectTo: typeof window !== 'undefined' ? `${window.location.origin}/pipeline/${slug}` : undefined,
      },
    })
    setSending(false)
    if (error) { setLoginError(error.message); return }
    setSent(true)
  }
  async function signOut() {
    await supabase.auth.signOut()
    setUserEmail(null); setPipeline(null); setItems([]); setReferences([])
  }

  const accent = pipeline?.accent || PINK

  const byDate = useMemo(() => {
    const m = new Map<string, Item[]>()
    for (const i of items) {
      if (!i.post_date) continue
      if (!m.has(i.post_date)) m.set(i.post_date, [])
      m.get(i.post_date)!.push(i)
    }
    return m
  }, [items])

  const counts = useMemo(() => {
    const c: Record<Status, number> = { brief: 0, progress: 0, approval: 0, done: 0 }
    items.forEach(i => { c[i.status]++ })
    return c
  }, [items])

  const campaignByDate = useMemo(() => {
    const m = new Map<string, CampaignPost[]>()
    for (const p of campaignPosts) {
      if (!p.scheduled_date) continue
      if (!m.has(p.scheduled_date)) m.set(p.scheduled_date, [])
      m.get(p.scheduled_date)!.push(p)
    }
    return m
  }, [campaignPosts])

  if (!authChecked) return <div className="min-h-screen p-10 text-sm" style={{ color: '#888' }}>Loading…</div>

  if (!userEmail) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6" style={{ backgroundColor: '#fff', color: '#000' }}>
        <form onSubmit={sendLink} className="w-full max-w-sm space-y-5">
          <div className="text-center mb-8">
            <h1 className="text-2xl font-bold" style={{ color: PINK }}>The Break Digital</h1>
            <p className="text-sm mt-1" style={{ color: '#666' }}>Sign in to view the content pipeline</p>
          </div>
          {sent ? (
            <div className="rounded-xl p-4 text-sm text-center" style={{ backgroundColor: `${PINK}18`, color: PINK }}>
              ✉ Check your email — we sent you a sign-in link.
            </div>
          ) : (
            <>
              <div>
                <label className="text-xs uppercase tracking-widest mb-2 block" style={{ color: '#666' }}>Your email</label>
                <input type="email" required value={email} onChange={e => setEmail(e.target.value)} autoComplete="email"
                  className="w-full rounded-xl px-4 py-3 focus:outline-none"
                  style={{ backgroundColor: 'rgba(0,0,0,0.04)', border: '1px solid rgba(0,0,0,0.1)' }} />
              </div>
              {loginError && <p className="text-sm text-center" style={{ color: '#ef4444' }}>{loginError}</p>}
              <button type="submit" disabled={sending || !email}
                className="w-full py-3 rounded-full font-semibold text-black transition-opacity hover:opacity-80 disabled:opacity-40"
                style={{ backgroundColor: PINK }}>
                {sending ? 'Sending…' : 'Email me a link'}
              </button>
              <p className="text-xs text-center" style={{ color: '#888' }}>No password needed.</p>
            </>
          )}
        </form>
      </div>
    )
  }

  if (error) return (
    <div className="min-h-screen flex items-center justify-center p-6 text-center" style={{ backgroundColor: '#fff', color: '#000' }}>
      <div>
        <h1 className="text-2xl font-bold mb-2">Not available</h1>
        <p className="text-sm" style={{ color: '#666' }}>{error}</p>
        <p className="text-xs mt-4" style={{ color: '#aaa' }}>Signed in as {userEmail}. Ask the sender to add you as a viewer.</p>
        <button onClick={signOut} className="mt-4 text-xs px-3 py-1.5 rounded-full" style={{ border: '1px solid rgba(0,0,0,0.1)', color: '#666' }}>Sign out</button>
      </div>
    </div>
  )
  if (!pipeline) return <div className="min-h-screen p-10 text-sm" style={{ color: '#888' }}>Loading pipeline…</div>

  // Build 6-row grid, Monday-start
  const first = startOfMonth(cursor.y, cursor.m)
  const firstWeekday = first.getDay()
  const monOffset = firstWeekday === 0 ? 6 : firstWeekday - 1
  const daysInMonth = new Date(cursor.y, cursor.m + 1, 0).getDate()
  const cells: (number | null)[] = Array.from({ length: monOffset }, () => null)
  for (let d = 1; d <= daysInMonth; d++) cells.push(d)
  while (cells.length % 7 !== 0) cells.push(null)
  const today = todayIso()

  function shiftMonth(delta: number) {
    setCursor(c => {
      const m = c.m + delta
      const y = c.y + Math.floor(m / 12)
      const nm = ((m % 12) + 12) % 12
      return { y, m: nm }
    })
  }

  return (
    <div className="min-h-screen pb-10" style={{ backgroundColor: '#fff', color: '#000' }}>
      <div className="max-w-6xl mx-auto px-4 pt-6 md:px-8 md:pt-10">
        <div className="flex items-start justify-between gap-3 mb-6">
          <div>
            <p className="text-xs uppercase tracking-widest" style={{ color: '#888' }}>Content pipeline · view-only</p>
            <h1 className="text-2xl font-bold" style={{ color: accent }}>{pipeline.title}</h1>
            {pipeline.client_name && <p className="text-sm mt-0.5" style={{ color: '#666' }}>{pipeline.client_name}</p>}
          </div>
          <div className="flex flex-col items-end gap-1.5">
            <span className="text-xs" style={{ color: '#888' }}>{userEmail}</span>
            <button onClick={signOut} className="text-xs px-3 py-1 rounded-full" style={{ border: '1px solid rgba(0,0,0,0.1)', color: '#666' }}>Sign out</button>
          </div>
        </div>

        <div className="flex gap-1 mb-5 border-b" style={{ borderColor: 'rgba(0,0,0,0.08)' }}>
          {([
            { id: 'plan' as const, label: '📅 Plan' },
            { id: 'grid' as const, label: '▦ Feed grid' },
            { id: 'vibes' as const, label: '🎨 References', count: references.length },
          ]).map(t => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className="px-4 py-2 text-sm font-medium -mb-px border-b-2"
              style={tab === t.id
                ? { borderColor: accent, color: '#000' }
                : { borderColor: 'transparent', color: '#888' }}>
              {t.label}{t.count !== undefined ? ` (${t.count})` : ''}
            </button>
          ))}
        </div>

        {tab === 'vibes' ? (
          <VibesPanel references={references} accent={accent} />
        ) : tab === 'grid' ? (
          <FeedGrid items={items} campaignPosts={campaignPosts} accent={accent} />
        ) : (
          <>
            <div className="grid grid-cols-4 gap-2 mb-5">
              {(['brief', 'progress', 'approval', 'done'] as Status[]).map(s => {
                const cfg = STATUS[s]
                return (
                  <div key={s} className="rounded-xl p-2.5"
                    style={{ backgroundColor: cfg.bg, border: `1px solid ${cfg.border}` }}>
                    <div className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: cfg.dot }} />
                      <span className="text-lg font-bold" style={{ color: cfg.text }}>{counts[s]}</span>
                    </div>
                    <div className="text-[10px] mt-0.5 leading-tight" style={{ color: cfg.text }}>{cfg.label}</div>
                  </div>
                )
              })}
            </div>

            <div className="flex gap-1 mb-5">
              {(['cal', 'list'] as const).map(v => (
                <button key={v} onClick={() => setView(v)}
                  className="px-4 py-1.5 rounded-full text-xs font-medium"
                  style={view === v
                    ? { backgroundColor: accent, color: '#000' }
                    : { color: '#666', border: '1px solid rgba(0,0,0,0.08)' }}>
                  {v === 'cal' ? '📅 Calendar' : '≡ List'}
                </button>
              ))}
            </div>

            {view === 'cal' ? (
              <div>
                <div className="flex items-center justify-between mb-3">
                  <button onClick={() => shiftMonth(-1)} className="w-9 h-9 rounded-full flex items-center justify-center" style={{ border: '1px solid rgba(0,0,0,0.1)' }}>←</button>
                  <h2 className="text-sm font-semibold">{monthName(first)}</h2>
                  <button onClick={() => shiftMonth(1)} className="w-9 h-9 rounded-full flex items-center justify-center" style={{ border: '1px solid rgba(0,0,0,0.1)' }}>→</button>
                </div>
                <div className="grid grid-cols-7 gap-0.5 mb-1">
                  {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
                    <div key={i} className="text-[10px] uppercase tracking-widest text-center py-1" style={{ color: '#888' }}>{d}</div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-0.5">
                  {cells.map((d, i) => {
                    if (d === null) return <div key={`b${i}`} className="aspect-square rounded-md" style={{ border: '1px dashed rgba(0,0,0,0.05)' }} />
                    const key = `${cursor.y}-${String(cursor.m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
                    const dayItems = byDate.get(key) || []
                    const dayCampaignPosts = campaignByDate.get(key) || []
                    const totalCount = dayItems.length + dayCampaignPosts.length
                    const isToday = key === today
                    // First approved campaign post's cover → backdrop thumbnail for the cell
                    const thumbPost = dayCampaignPosts[0]
                    const thumb = thumbPost?.assets[0]?.file_type === 'video'
                      ? thumbPost?.assets[0]?.thumbnail_url
                      : thumbPost?.assets[0]?.file_url
                    return (
                      <button key={key} onClick={() => totalCount > 0 && setDayDetail(key)}
                        className="rounded-lg p-2 relative overflow-hidden text-left flex flex-col gap-1.5"
                        style={{
                          minHeight: '150px',
                          border: `1px solid ${isToday ? accent : 'rgba(0,0,0,0.08)'}`,
                          backgroundColor: isToday ? `${accent}08` : '#fff',
                          cursor: totalCount > 0 ? 'pointer' : 'default',
                        }}>
                        {thumb && (
                          <>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={thumb} alt="" className="absolute inset-0 w-full h-full object-cover" />
                            <div className="absolute inset-0" style={{ background: 'linear-gradient(to bottom, rgba(255,255,255,0.75) 0%, rgba(255,255,255,0.4) 100%)' }} />
                          </>
                        )}
                        <div className="relative text-sm font-semibold leading-none" style={{ color: isToday ? accent : '#333' }}>{d}</div>
                        <div className="relative flex flex-col gap-1 flex-1 overflow-hidden">
                          {dayItems.slice(0, 3).map(it => {
                            const cfg = STATUS[it.status]
                            return (
                              <div key={it.id} className="rounded px-1.5 py-1 text-[11px] leading-snug"
                                style={{
                                  backgroundColor: cfg.bg, color: cfg.text, border: `1px solid ${cfg.border}`,
                                  display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                                }}>
                                {it.title}
                              </div>
                            )
                          })}
                          {dayCampaignPosts.slice(0, Math.max(0, 3 - dayItems.length)).map(p => (
                            <div key={p.id} className="rounded px-1.5 py-1 text-[11px] leading-snug italic"
                              style={{
                                backgroundColor: 'rgba(255,255,255,0.9)', color: '#333', border: '1px dashed rgba(0,0,0,0.2)',
                                display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                              }}>
                              📎 {p.caption || p.campaign_title}
                            </div>
                          ))}
                          {totalCount > 3 && (
                            <div className="text-[10px] px-0.5 font-medium" style={{ color: accent }}>
                              +{totalCount - 3} more
                            </div>
                          )}
                        </div>
                      </button>
                    )
                  })}
                </div>

                <h3 className="text-xs uppercase tracking-widest mt-6 mb-2" style={{ color: '#888' }}>This month</h3>
                <ItemList items={items.filter(i => i.post_date && i.post_date.startsWith(`${cursor.y}-${String(cursor.m + 1).padStart(2, '0')}`))} onOpen={setDetail} />
                {items.filter(i => !i.post_date).length > 0 && (
                  <>
                    <h3 className="text-xs uppercase tracking-widest mt-6 mb-2" style={{ color: '#888' }}>No date yet</h3>
                    <ItemList items={items.filter(i => !i.post_date)} onOpen={setDetail} />
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-5">
                {(['brief', 'progress', 'approval', 'done'] as Status[]).map(s => {
                  const group = items.filter(i => i.status === s)
                  if (!group.length) return null
                  const cfg = STATUS[s]
                  return (
                    <div key={s}>
                      <h3 className="text-xs uppercase tracking-widest mb-2 flex items-center gap-1.5" style={{ color: cfg.text }}>
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: cfg.dot }} />
                        {cfg.label} ({group.length})
                      </h3>
                      <ItemList items={group} onOpen={setDetail} />
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}
      </div>

      {dayDetail && (
        <DaySheet dateKey={dayDetail} items={byDate.get(dayDetail) || []}
          onPickItem={(it) => { setDayDetail(null); setDetail(it) }}
          onClose={() => setDayDetail(null)} />
      )}
      {detail && <DetailSheet item={detail} accent={accent} onClose={() => setDetail(null)} />}

      <p className="text-center text-[10px] mt-10" style={{ color: '#aaa' }}>
        Shared with you by The Break Digital · view-only
      </p>
    </div>
  )
}

function ItemList({ items, onOpen }: { items: Item[]; onOpen: (i: Item) => void }) {
  const sorted = [...items].sort((a, b) => (a.post_date || '9999').localeCompare(b.post_date || '9999'))
  return (
    <div className="space-y-2">
      {sorted.map(it => {
        const cfg = STATUS[it.status]
        return (
          <button key={it.id} onClick={() => onOpen(it)}
            className="w-full rounded-xl p-3 flex items-start gap-3 text-left"
            style={{ backgroundColor: '#fff', border: `1px solid ${cfg.border}` }}>
            <span className="shrink-0 w-2.5 h-2.5 rounded-full mt-1.5" style={{ backgroundColor: cfg.dot }} />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium" style={{ color: '#000' }}>{it.title}</p>
              <p className="text-xs mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5" style={{ color: '#666' }}>
                {it.post_date && <span>📅 {formatShort(it.post_date)}</span>}
                {it.platform.length > 0 && <span>{it.platform.join(' · ')}</span>}
              </p>
            </div>
            <span className="shrink-0 text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full"
              style={{ backgroundColor: cfg.bg, color: cfg.text, border: `1px solid ${cfg.border}` }}>
              {cfg.label}
            </span>
          </button>
        )
      })}
    </div>
  )
}

type GridTile =
  | { kind: 'post'; id: string; date: string | null; post: CampaignPost }
  | { kind: 'plan'; id: string; date: string | null; item: Item }

function FeedGrid({ items, campaignPosts, accent }: { items: Item[]; campaignPosts: CampaignPost[]; accent: string }) {
  // Combined grid: approved campaign posts (with real thumbnails) + pipeline items on their own dates.
  // Newest-first, mirroring how the feed will read.
  const tiles: GridTile[] = [
    ...campaignPosts.filter(p => p.scheduled_date).map(p => ({ kind: 'post' as const, id: p.id, date: p.scheduled_date, post: p })),
    ...items.filter(i => i.post_date).map(i => ({ kind: 'plan' as const, id: i.id, date: i.post_date, item: i })),
  ].sort((a, b) => (b.date || '').localeCompare(a.date || ''))

  if (tiles.length === 0) {
    return <p className="text-sm py-10 text-center" style={{ color: '#888' }}>No scheduled posts yet.</p>
  }
  return (
    <div>
      <p className="text-xs mb-3" style={{ color: '#888' }}>
        How the feed will read, newest first. Approved assets have thumbnails; planned posts without assets show as colored tiles.
      </p>
      <div className="grid grid-cols-3 gap-0.5" style={{ maxWidth: 560 }}>
        {tiles.map(t => {
          if (t.kind === 'post') {
            const asset = t.post.assets[0]
            const thumb = asset?.file_type === 'video' ? asset.thumbnail_url : asset?.file_url
            return (
              <div key={t.id} className="aspect-square relative overflow-hidden" style={{ backgroundColor: '#f2f2f2' }}>
                {thumb ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={thumb} alt="" className="absolute inset-0 w-full h-full object-cover" />
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center text-[10px]" style={{ color: '#aaa' }}>No image</div>
                )}
                {t.post.assets.length > 1 && (
                  <div className="absolute top-1.5 right-1.5 text-white text-[10px] font-semibold drop-shadow">⧉</div>
                )}
                {asset?.file_type === 'video' && (
                  <div className="absolute top-1.5 right-1.5 text-white text-[12px] drop-shadow">▶</div>
                )}
                {t.date && (
                  <div className="absolute bottom-1 left-1 text-[9px] font-semibold px-1 py-0.5 rounded"
                    style={{ color: '#000', backgroundColor: 'rgba(255,255,255,0.9)' }}>
                    {new Date(t.date + 'T00:00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}
                  </div>
                )}
              </div>
            )
          }
          const it = t.item
          const cfg = STATUS[it.status]
          const platforms = (it.platform || []).filter(p => p !== 'Other')
          return (
            <div key={t.id} className="aspect-square relative overflow-hidden flex flex-col p-2.5"
              style={{ backgroundColor: cfg.bg, border: `1px solid ${cfg.border}` }}>
              <div className="flex items-center gap-1 mb-1">
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: cfg.dot }} />
                <span className="text-[9px] font-semibold uppercase tracking-wide" style={{ color: cfg.text }}>
                  {new Date(it.post_date! + 'T00:00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}
                </span>
              </div>
              <p className="text-[11px] leading-snug font-medium flex-1 overflow-hidden"
                style={{ color: cfg.text, display: '-webkit-box', WebkitLineClamp: 6, WebkitBoxOrient: 'vertical' }}>
                {it.title}
              </p>
              {platforms.length > 0 && (
                <p className="text-[8px] mt-1 uppercase tracking-wide opacity-70" style={{ color: cfg.text }}>
                  {platforms.join(' · ')}
                </p>
              )}
            </div>
          )
        })}
      </div>
      <p className="text-[11px] mt-3" style={{ color: '#aaa' }}>
        {tiles.filter(t => t.kind === 'post').length} approved · {tiles.filter(t => t.kind === 'plan').length} planned
      </p>
    </div>
  )
}

function VibesPanel({ references, accent }: { references: Reference[]; accent: string }) {
  if (references.length === 0) {
    return <p className="text-sm py-10 text-center" style={{ color: '#888' }}>No references added yet.</p>
  }
  const groups = new Map<string, Reference[]>()
  for (const r of references) {
    const k = r.category || 'Other'
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k)!.push(r)
  }
  return (
    <div className="space-y-6">
      {[...groups.entries()].map(([cat, refs]) => (
        <div key={cat}>
          <h3 className="text-xs uppercase tracking-widest mb-3" style={{ color: '#888' }}>
            {cat === 'style' ? 'Style references' : cat === 'resource' ? 'Resources' : cat === 'press' ? 'Press' : cat}
          </h3>
          <div className="grid gap-2 md:grid-cols-2">
            {refs.map(r => {
              let host = r.url
              try { host = new URL(r.url).hostname.replace('www.', '') } catch {}
              return (
                <a key={r.id} href={r.url} target="_blank" rel="noreferrer"
                  className="rounded-xl p-3 flex items-start gap-3 transition-opacity hover:opacity-80"
                  style={{ backgroundColor: '#fff', border: '1px solid rgba(0,0,0,0.08)' }}>
                  <span className="shrink-0 text-lg">🔗</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium" style={{ color: '#000' }}>{r.label}</p>
                    <p className="text-xs mt-0.5 truncate" style={{ color: accent }}>{host}</p>
                    {r.notes && <p className="text-xs mt-1" style={{ color: '#666' }}>{r.notes}</p>}
                  </div>
                </a>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

function DaySheet({ dateKey, items, onPickItem, onClose }: {
  dateKey: string; items: Item[]; onPickItem: (i: Item) => void; onClose: () => void
}) {
  const label = new Date(dateKey + 'T00:00:00').toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.3)' }}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="w-full md:max-w-md bg-white rounded-t-3xl md:rounded-3xl p-5 md:p-6 space-y-3 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[10px] uppercase tracking-widest" style={{ color: '#888' }}>Day plan</p>
            <h2 className="text-lg font-bold">{label}</h2>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full" style={{ color: '#888' }}>✕</button>
        </div>
        <ItemList items={items} onOpen={onPickItem} />
      </div>
    </div>
  )
}

function DetailSheet({ item, accent, onClose }: { item: Item; accent: string; onClose: () => void }) {
  const cfg = STATUS[item.status]
  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.3)' }}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="w-full md:max-w-md bg-white rounded-t-3xl md:rounded-3xl p-5 md:p-6 space-y-3 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full inline-block mb-2"
              style={{ backgroundColor: cfg.bg, color: cfg.text, border: `1px solid ${cfg.border}` }}>
              {cfg.label}
            </span>
            <h2 className="text-lg font-bold" style={{ color: accent }}>{item.title}</h2>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full" style={{ color: '#888' }}>✕</button>
        </div>
        <div className="space-y-2 text-sm">
          {item.post_date && <p><span style={{ color: '#888' }}>📅 Post date:</span> {formatShort(item.post_date)}</p>}
          {item.build_deadline && <p><span style={{ color: '#888' }}>🛠 Build by:</span> {formatShort(item.build_deadline)}</p>}
          {item.owner !== 'Unassigned' && <p><span style={{ color: '#888' }}>👤 Owner:</span> {item.owner}</p>}
          {item.platform.length > 0 && <p><span style={{ color: '#888' }}>Platforms:</span> {item.platform.join(' · ')}</p>}
        </div>
        {item.notes && (
          <div className="rounded-xl p-3 text-sm whitespace-pre-wrap" style={{ backgroundColor: 'rgba(0,0,0,0.03)', color: '#333' }}>
            {item.notes}
          </div>
        )}
      </div>
    </div>
  )
}
