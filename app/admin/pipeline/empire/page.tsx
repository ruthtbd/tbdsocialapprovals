'use client'

// Empire of the Sun content pipeline — test build.
// Stores items in localStorage so Ruth can play with it before we wire it to the DB.
// Mobile-first (compact day cells, swipeable months, bottom sheet detail) with desktop fallback.
// Also pulls in posts from any Supabase campaign titled "Empire…" as read-only reference entries.

import { useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'

type Status = 'brief' | 'progress' | 'approval' | 'done'
type Owner = 'Luke/Snaps' | 'Pete' | 'Ruth' | 'Unassigned'
type Item = {
  id: string
  title: string
  status: Status
  date: string | null         // YYYY-MM-DD — the day the thing lives on in the calendar
  buildDeadline: string | null // YYYY-MM-DD — when it has to be CREATED by
  platform: ('Instagram' | 'Instagram Stories' | 'TikTok' | 'YouTube Shorts' | 'Other')[]
  owner: Owner
  notes: string
}
const OWNERS: Owner[] = ['Luke/Snaps', 'Pete', 'Ruth', 'Unassigned']

const STATUS: Record<Status, { label: string; dot: string; bg: string; border: string; text: string }> = {
  brief:    { label: 'To brief',     dot: '#3b82f6', bg: '#3b82f615', border: '#3b82f640', text: '#1e40af' },
  progress: { label: 'In progress',  dot: '#eab308', bg: '#eab30815', border: '#eab30840', text: '#854d0e' },
  approval: { label: 'Out for approval', dot: '#f6a7d7', bg: '#f6a7d715', border: '#f6a7d760', text: '#9d174d' },
  done:     { label: 'Created',      dot: '#10b981', bg: '#10b98115', border: '#10b98140', text: '#065f46' },
}

const PINK = '#f6a7d7'
const STORAGE_KEY = 'empire_pipeline_v1'

function uid() { return Math.random().toString(36).slice(2, 10) }

// Seed items pulled from the brief Ruth pasted — the Empire timeline Dec 2026 → Mar 2027.
// Covers: Spotify Wrapped, White Beauty Ch 4, Way To Go Reimagined pack (M-High + EP), the
// AUS/NZ Afterlife tour push (Pete's NA live content → fresh posts), merch comp, 2027 dates
// graphic, and per-city announce/countdown/show-day posts for every AUS/NZ date.
// Clicking "Load test data" on the page replaces current items with this list.
const SEED_ITEMS: Omit<Item, 'id'>[] = [
  // ───── This week ─────
  {
    title: 'Spotify Wrapped 2026 post',
    status: 'approval',
    date: '2026-12-04',
    buildDeadline: '2026-12-03',
    platform: ['Instagram', 'Instagram Stories', 'TikTok', 'Other'],
    owner: 'Ruth',
    notes: '#6 local artist · Walking on a Dream #5 local song & #4 local album · We Are The People #8 local song.',
  },
  {
    title: 'White Beauty Guitar, Ch 4: One Of One — longform',
    status: 'done',
    date: '2026-12-03',
    buildDeadline: '2026-12-03',
    platform: ['Other'],
    owner: 'Luke/Snaps',
    notes: 'Live on YouTube — went out today.',
  },
  {
    title: 'White Beauty Ch 4 — teaser cutdowns',
    status: 'done',
    date: '2026-12-03',
    buildDeadline: '2026-12-03',
    platform: ['Instagram', 'Instagram Stories', 'TikTok', 'YouTube Shorts', 'Other'],
    owner: 'Luke/Snaps',
    notes: 'IG, Stories, TikTok, Shorts, X and FB — all out today.',
  },
  {
    title: 'Way To Go remixes announcement on X',
    status: 'approval',
    date: '2026-12-04',
    buildDeadline: '2026-12-04',
    platform: ['Other'],
    owner: 'Ruth',
    notes: 'Aaron Hibell + Kolter remixes are out — not posted on X yet.',
  },

  // ───── Way To Go Reimagined pack ─────
  {
    title: 'M-High Remix release post',
    status: 'brief',
    date: '2026-12-04',
    buildDeadline: '2026-12-03',
    platform: ['Instagram', 'Instagram Stories', 'TikTok', 'Other'],
    owner: 'Unassigned',
    notes: 'Way To Go Reimagined — M-High Remix out Dec 4.',
  },
  {
    title: 'EP Pack Release — Focus Track: Alan Walker',
    status: 'brief',
    date: '2026-12-18',
    buildDeadline: '2026-12-16',
    platform: ['Instagram', 'Instagram Stories', 'TikTok', 'YouTube Shorts', 'Other'],
    owner: 'Unassigned',
    notes: 'Way To Go Reimagined EP drops Dec 18 — focus track Alan Walker. Full pack: Aaron Hibell (Nov 6), Kolter (Nov 20), M-High (Dec 4), Alan Walker (Dec 18).',
  },

  // ───── AUS/NZ Afterlife tour push (through the holidays) ─────
  {
    title: 'NA tour recap — AUS/NZ teaser reel',
    status: 'brief',
    date: '2026-12-10',
    buildDeadline: '2026-12-09',
    platform: ['Instagram', 'TikTok', 'YouTube Shorts'],
    owner: 'Pete',
    notes: 'Pete sending through NA live content — cut into fresh reel to push AUS/NZ dates.',
  },
  {
    title: 'Fan interview cutdowns from NA tour',
    status: 'brief',
    date: '2026-12-12',
    buildDeadline: '2026-12-11',
    platform: ['Instagram', 'TikTok'],
    owner: 'Pete',
    notes: 'VIP + fan interview edits from NA — re-use for AUS/NZ hype.',
  },
  {
    title: 'Smashed Guitar live-auction promo',
    status: 'brief',
    date: '2026-12-15',
    buildDeadline: '2026-12-14',
    platform: ['Instagram', 'Instagram Stories', 'TikTok'],
    owner: 'Pete',
    notes: 'Luke smashes a guitar every show, live auction runs through tour — carry promo into AUS/NZ run.',
  },
  {
    title: 'AUS/NZ Afterlife tour — holiday push bundle',
    status: 'brief',
    date: null,
    buildDeadline: null,
    platform: ['Instagram', 'Instagram Stories', 'TikTok'],
    owner: 'Pete',
    notes: 'Rolling asset bundle — pull from NA tour live content, Pete to send through.',
  },

  // ───── Merch comp ─────
  {
    title: 'Merch competition for AUS/NZ ticket buyers',
    status: 'brief',
    date: null,
    buildDeadline: null,
    platform: ['Instagram', 'Instagram Stories', 'TikTok'],
    owner: 'Ruth',
    notes: 'Waiting on plan — Maya to share more info.',
  },

  // ───── New Year ─────
  {
    title: '2027 dates graphic',
    status: 'brief',
    date: '2027-01-02',
    buildDeadline: '2026-12-29',
    platform: ['Instagram', 'Instagram Stories', 'TikTok', 'Other'],
    owner: 'Luke/Snaps',
    notes: 'AUS/NZ Afterlife (Feb 19 – Mar 6), Pal Norte 28 Mar, Coachella Apr 11 + 18, Sand In My Boots 21–23 May. Santa Barbara Bowl Apr 14 + Bill Graham Apr 15 TBC.',
  },

  // ───── AUS/NZ per-city rollout ─────
  // Pattern per city: announce (4w out) → countdown (1w out) → show-day recap (same day).
  {
    title: 'Auckland announce — Spark Arena',
    status: 'brief',
    date: '2027-01-22',
    buildDeadline: '2027-01-20',
    platform: ['Instagram', 'Instagram Stories', 'TikTok'],
    owner: 'Luke/Snaps',
    notes: 'Feb 19 · Spark Arena, Auckland NZ.',
  },
  {
    title: 'Brisbane announce — Riverstage',
    status: 'brief',
    date: '2027-01-24',
    buildDeadline: '2027-01-22',
    platform: ['Instagram', 'Instagram Stories', 'TikTok'],
    owner: 'Luke/Snaps',
    notes: 'Feb 21 · Riverstage, Brisbane AUS.',
  },
  {
    title: 'Sydney announce — Afterpay',
    status: 'brief',
    date: '2027-01-28',
    buildDeadline: '2027-01-26',
    platform: ['Instagram', 'Instagram Stories', 'TikTok'],
    owner: 'Luke/Snaps',
    notes: 'Feb 25 · Afterpay, Sydney AUS.',
  },
  {
    title: 'Melbourne announce — Sidney Myer Music Bowl',
    status: 'brief',
    date: '2027-01-30',
    buildDeadline: '2027-01-28',
    platform: ['Instagram', 'Instagram Stories', 'TikTok'],
    owner: 'Luke/Snaps',
    notes: 'Feb 27 · Sidney Myer Music Bowl, Melbourne AUS.',
  },
  {
    title: 'Adelaide announce — AEC Arena',
    status: 'brief',
    date: '2027-02-02',
    buildDeadline: '2027-01-31',
    platform: ['Instagram', 'Instagram Stories', 'TikTok'],
    owner: 'Luke/Snaps',
    notes: 'Mar 2 · AEC Arena, Adelaide AUS.',
  },
  {
    title: 'Perth announce — RAC Arena',
    status: 'brief',
    date: '2027-02-06',
    buildDeadline: '2027-02-04',
    platform: ['Instagram', 'Instagram Stories', 'TikTok'],
    owner: 'Luke/Snaps',
    notes: 'Mar 6 · RAC Arena, Perth AUS.',
  },

  // Show-day recaps for the tour itself
  {
    title: 'Auckland show-day recap',
    status: 'brief',
    date: '2027-02-19',
    buildDeadline: '2027-02-20',
    platform: ['Instagram', 'TikTok', 'YouTube Shorts'],
    owner: 'Pete',
    notes: 'Spark Arena recap reel + VIP/fan cutdown.',
  },
  {
    title: 'Brisbane show-day recap',
    status: 'brief',
    date: '2027-02-21',
    buildDeadline: '2027-02-22',
    platform: ['Instagram', 'TikTok', 'YouTube Shorts'],
    owner: 'Pete',
    notes: 'Riverstage recap reel + VIP/fan cutdown.',
  },
  {
    title: 'Sydney show-day recap',
    status: 'brief',
    date: '2027-02-25',
    buildDeadline: '2027-02-26',
    platform: ['Instagram', 'TikTok', 'YouTube Shorts'],
    owner: 'Pete',
    notes: 'Afterpay recap reel + VIP/fan cutdown.',
  },
  {
    title: 'Melbourne show-day recap',
    status: 'brief',
    date: '2027-02-27',
    buildDeadline: '2027-02-28',
    platform: ['Instagram', 'TikTok', 'YouTube Shorts'],
    owner: 'Pete',
    notes: 'Sidney Myer recap reel + VIP/fan cutdown.',
  },
  {
    title: 'Adelaide show-day recap',
    status: 'brief',
    date: '2027-03-02',
    buildDeadline: '2027-03-03',
    platform: ['Instagram', 'TikTok', 'YouTube Shorts'],
    owner: 'Pete',
    notes: 'AEC Arena recap reel + VIP/fan cutdown.',
  },
  {
    title: 'Perth show-day recap',
    status: 'brief',
    date: '2027-03-06',
    buildDeadline: '2027-03-07',
    platform: ['Instagram', 'TikTok', 'YouTube Shorts'],
    owner: 'Pete',
    notes: 'RAC Arena recap reel + VIP/fan cutdown. End of AUS/NZ Afterlife run.',
  },
]
function todayIso() { return new Date().toISOString().slice(0, 10) }
function startOfMonth(y: number, m: number) { return new Date(y, m, 1) }
function monthName(d: Date) { return d.toLocaleDateString('en-AU', { month: 'long', year: 'numeric' }) }
function formatShort(d: string | null) {
  if (!d) return null
  return new Date(d + 'T00:00:00').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' })
}

export default function EmpirePipelinePage() {
  const [items, setItems] = useState<Item[]>([])
  const [campaignPosts, setCampaignPosts] = useState<{ id: string; caption: string | null; scheduled_date: string | null; status: string | null; campaign_title: string }[]>([])
  const [view, setView] = useState<'cal' | 'list'>('cal')
  const [cursor, setCursor] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() } })
  const [filter, setFilter] = useState<Status | 'all'>('all')
  const [editing, setEditing] = useState<Item | null>(null)
  const [dayDetail, setDayDetail] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)

  // Load from localStorage once on mount
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Item>[]
        // Backfill owner for items created before the field existed
        setItems(parsed.map(x => ({ ...x, owner: x.owner ?? 'Unassigned' } as Item)))
      }
    } catch { /* fine */ }
    setLoaded(true)
  }, [])
  // Also pull in posts from any Supabase campaign titled with "Empire" so Ruth can see the
  // already-approved content calendar on the same grid. These are read-only references.
  useEffect(() => {
    (async () => {
      const { data: camps } = await supabase.from('campaigns').select('id, title').is('deleted_at', null).ilike('title', '%empire%')
      if (!camps?.length) return
      const { data: posts } = await supabase.from('posts')
        .select('id, caption, scheduled_date, status, campaign_id')
        .in('campaign_id', camps.map(c => c.id))
        .is('deleted_at', null)
      const titleMap = new Map(camps.map(c => [c.id, c.title]))
      setCampaignPosts((posts || []).map(p => ({
        id: p.id, caption: p.caption, scheduled_date: p.scheduled_date, status: p.status,
        campaign_title: titleMap.get(p.campaign_id) || 'Campaign',
      })))
    })()
  }, [])

  // Persist on every change (after the initial load so we don't nuke saved data with empty state)
  useEffect(() => {
    if (!loaded) return
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items)) } catch {}
  }, [items, loaded])

  const visible = useMemo(() => filter === 'all' ? items : items.filter(i => i.status === filter), [items, filter])
  const byDate = useMemo(() => {
    const m = new Map<string, Item[]>()
    for (const i of visible) {
      if (!i.date) continue
      if (!m.has(i.date)) m.set(i.date, [])
      m.get(i.date)!.push(i)
    }
    return m
  }, [visible])

  const campaignByDate = useMemo(() => {
    const m = new Map<string, typeof campaignPosts>()
    for (const p of campaignPosts) {
      if (!p.scheduled_date) continue
      if (!m.has(p.scheduled_date)) m.set(p.scheduled_date, [])
      m.get(p.scheduled_date)!.push(p)
    }
    return m
  }, [campaignPosts])

  const counts = useMemo(() => {
    const c: Record<Status, number> = { brief: 0, progress: 0, approval: 0, done: 0 }
    items.forEach(i => { c[i.status]++ })
    return c
  }, [items])

  function newItem(date: string | null = null) {
    setEditing({ id: '', title: '', status: 'brief', date, buildDeadline: null, platform: [], owner: 'Unassigned', notes: '' })
  }
  function saveItem(it: Item) {
    if (!it.title.trim()) return
    setItems(p => {
      if (!it.id) return [...p, { ...it, id: uid() }]
      return p.map(x => x.id === it.id ? it : x)
    })
    setEditing(null)
  }
  function deleteItem(id: string) {
    if (!confirm('Delete this item?')) return
    setItems(p => p.filter(x => x.id !== id))
    setEditing(null)
  }
  function shiftMonth(delta: number) {
    setCursor(c => {
      const m = c.m + delta
      const y = c.y + Math.floor(m / 12)
      const nm = ((m % 12) + 12) % 12
      return { y, m: nm }
    })
  }

  // Build 6-row grid, Monday-start
  const first = startOfMonth(cursor.y, cursor.m)
  const firstWeekday = first.getDay()
  const monOffset = firstWeekday === 0 ? 6 : firstWeekday - 1
  const daysInMonth = new Date(cursor.y, cursor.m + 1, 0).getDate()
  const cells: (number | null)[] = Array.from({ length: monOffset }, () => null)
  for (let d = 1; d <= daysInMonth; d++) cells.push(d)
  while (cells.length % 7 !== 0) cells.push(null)

  const today = todayIso()

  return (
    <div className="min-h-screen pb-20" style={{ backgroundColor: '#fff', color: '#000' }}>
      <div className="max-w-3xl mx-auto px-4 pt-6 md:px-8 md:pt-10">
        <div className="flex items-start justify-between gap-3 mb-6">
          <div>
            <p className="text-xs uppercase tracking-widest" style={{ color: '#888' }}>Pipeline · test</p>
            <h1 className="text-2xl font-bold" style={{ color: PINK }}>Empire of the Sun</h1>
          </div>
          <div className="flex flex-col gap-2 items-end">
            <button onClick={() => newItem(null)}
              className="shrink-0 px-4 py-2 rounded-full text-sm font-semibold text-black"
              style={{ backgroundColor: PINK }}>+ New</button>
            <button onClick={() => {
              if (items.length > 0 && !confirm(`This will replace your ${items.length} current items with the Dec 2026 seed data. Continue?`)) return
              setItems(SEED_ITEMS.map(s => ({ ...s, id: uid() })))
            }}
              className="shrink-0 text-[10px] px-2.5 py-1 rounded-full"
              style={{ border: '1px solid rgba(0,0,0,0.1)', color: '#888' }}>
              {items.length === 0 ? 'Load test data' : 'Reset to test data'}
            </button>
          </div>
        </div>

        {/* Status counts — tappable filter chips */}
        <div className="grid grid-cols-4 gap-2 mb-5">
          {(['brief', 'progress', 'approval', 'done'] as Status[]).map(s => {
            const cfg = STATUS[s]
            const active = filter === s
            return (
              <button key={s} onClick={() => setFilter(active ? 'all' : s)}
                className="rounded-xl p-2.5 text-left transition-all"
                style={{
                  backgroundColor: active ? cfg.bg : '#fafafa',
                  border: `1px solid ${active ? cfg.border : 'rgba(0,0,0,0.08)'}`,
                }}>
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: cfg.dot }} />
                  <span className="text-lg font-bold" style={{ color: active ? cfg.text : '#000' }}>{counts[s]}</span>
                </div>
                <div className="text-[10px] mt-0.5 leading-tight" style={{ color: active ? cfg.text : '#666' }}>
                  {cfg.label}
                </div>
              </button>
            )
          })}
        </div>

        {/* View toggle */}
        <div className="flex gap-1 mb-5">
          {(['cal', 'list'] as const).map(v => (
            <button key={v} onClick={() => setView(v)}
              className="px-4 py-1.5 rounded-full text-xs font-medium"
              style={view === v
                ? { backgroundColor: PINK, color: '#000' }
                : { color: '#666', border: '1px solid rgba(0,0,0,0.08)' }}>
              {v === 'cal' ? '📅 Calendar' : '≡ List'}
            </button>
          ))}
          {filter !== 'all' && (
            <button onClick={() => setFilter('all')}
              className="ml-auto text-xs" style={{ color: '#888' }}>
              Clear filter ×
            </button>
          )}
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
                const isToday = key === today
                const dayCampaignPosts = campaignByDate.get(key) || []
                const totalCount = dayItems.length + dayCampaignPosts.length
                return (
                  <button key={key}
                    onClick={() => totalCount > 0 ? setDayDetail(key) : newItem(key)}
                    className="rounded-md p-1.5 relative overflow-hidden text-left transition-colors flex flex-col gap-1"
                    style={{
                      minHeight: '96px',
                      border: `1px solid ${isToday ? PINK : 'rgba(0,0,0,0.08)'}`,
                      backgroundColor: isToday ? `${PINK}08` : '#fff',
                    }}>
                    <div className="text-[11px] font-semibold leading-none" style={{ color: isToday ? PINK : '#333' }}>{d}</div>
                    <div className="flex flex-col gap-1 flex-1 overflow-hidden">
                      {dayItems.slice(0, 2).map(it => {
                        const cfg = STATUS[it.status]
                        return (
                          <div key={it.id} className="rounded-sm px-1 py-0.5 text-[10px] leading-tight"
                            style={{
                              backgroundColor: cfg.bg, color: cfg.text, border: `1px solid ${cfg.border}`,
                              display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                            }}>
                            {it.title}
                          </div>
                        )
                      })}
                      {dayCampaignPosts.slice(0, Math.max(0, 2 - dayItems.length)).map(p => (
                        <div key={p.id} className="rounded-sm px-1 py-0.5 text-[10px] leading-tight italic"
                          style={{
                            backgroundColor: 'rgba(0,0,0,0.04)', color: '#666', border: '1px dashed rgba(0,0,0,0.15)',
                            display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                          }}
                          title={`From ${p.campaign_title}`}>
                          📎 {p.caption || 'Untitled'}
                        </div>
                      ))}
                      {totalCount > 2 && (
                        <div
                          role="link"
                          onClick={(e) => { e.stopPropagation(); setDayDetail(key) }}
                          className="text-[9px] px-0.5 font-medium cursor-pointer"
                          style={{ color: PINK }}>
                          +{totalCount - 2} more
                        </div>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>

            {/* Below-calendar: list of items in the viewed month */}
            <h3 className="text-xs uppercase tracking-widest mt-6 mb-2" style={{ color: '#888' }}>This month</h3>
            <MonthItems items={visible.filter(i => i.date && i.date.startsWith(`${cursor.y}-${String(cursor.m + 1).padStart(2, '0')}`))}
              onOpen={setEditing} />
            {visible.filter(i => !i.date).length > 0 && (
              <>
                <h3 className="text-xs uppercase tracking-widest mt-6 mb-2" style={{ color: '#888' }}>No date yet</h3>
                <MonthItems items={visible.filter(i => !i.date)} onOpen={setEditing} />
              </>
            )}
          </div>
        ) : (
          // List view — grouped by status
          <div className="space-y-5">
            {(['brief', 'progress', 'approval', 'done'] as Status[]).map(s => {
              const group = visible.filter(i => i.status === s)
              if (!group.length) return null
              const cfg = STATUS[s]
              return (
                <div key={s}>
                  <h3 className="text-xs uppercase tracking-widest mb-2 flex items-center gap-1.5" style={{ color: cfg.text }}>
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: cfg.dot }} />
                    {cfg.label} ({group.length})
                  </h3>
                  <MonthItems items={group} onOpen={setEditing} />
                </div>
              )
            })}
            {visible.length === 0 && (
              <div className="rounded-2xl p-8 text-center text-sm" style={{ border: '1px dashed rgba(0,0,0,0.15)', color: '#888' }}>
                Nothing here yet. Tap <strong>+ New</strong> to add your first item.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Day-detail sheet — shows every item + campaign post on a date so you can pick one */}
      {dayDetail && (
        <DayDetailSheet
          dateKey={dayDetail}
          items={byDate.get(dayDetail) || []}
          campaignPosts={campaignByDate.get(dayDetail) || []}
          onPickItem={(it) => { setDayDetail(null); setEditing(it) }}
          onAdd={() => { setDayDetail(null); newItem(dayDetail) }}
          onClose={() => setDayDetail(null)}
        />
      )}

      {/* Edit modal — bottom sheet on mobile, centered on desktop */}
      {editing && (
        <EditModal item={editing} onSave={saveItem} onDelete={editing.id ? () => deleteItem(editing.id) : undefined} onClose={() => setEditing(null)} />
      )}

      <p className="fixed bottom-2 left-0 right-0 text-center text-[10px]" style={{ color: '#aaa' }}>
        Test mode — items saved only to this browser.
      </p>
    </div>
  )
}

function DayDetailSheet({ dateKey, items, campaignPosts, onPickItem, onAdd, onClose }: {
  dateKey: string
  items: Item[]
  campaignPosts: { id: string; caption: string | null; scheduled_date: string | null; status: string | null; campaign_title: string }[]
  onPickItem: (i: Item) => void
  onAdd: () => void
  onClose: () => void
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

        {items.length === 0 && campaignPosts.length === 0 && (
          <p className="text-sm py-6 text-center" style={{ color: '#888' }}>Nothing on this day yet.</p>
        )}

        {items.length > 0 && (
          <div className="space-y-2">
            {items.map(it => {
              const cfg = STATUS[it.status]
              return (
                <button key={it.id} onClick={() => onPickItem(it)}
                  className="w-full rounded-xl p-3 flex items-start gap-3 text-left"
                  style={{ backgroundColor: '#fff', border: `1px solid ${cfg.border}` }}>
                  <span className="shrink-0 w-2.5 h-2.5 rounded-full mt-1.5" style={{ backgroundColor: cfg.dot }} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium" style={{ color: '#000' }}>{it.title}</p>
                    <p className="text-xs mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5" style={{ color: '#666' }}>
                      {it.owner && it.owner !== 'Unassigned' && <span>👤 {it.owner}</span>}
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
        )}

        {campaignPosts.length > 0 && (
          <div className="space-y-2">
            <p className="text-[10px] uppercase tracking-widest pt-2" style={{ color: '#888' }}>From campaigns</p>
            {campaignPosts.map(p => (
              <div key={p.id} className="w-full rounded-xl p-3 flex items-start gap-3 text-left"
                style={{ backgroundColor: 'rgba(0,0,0,0.03)', border: '1px dashed rgba(0,0,0,0.15)' }}>
                <span className="shrink-0 text-base">📎</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm italic" style={{ color: '#333' }}>{p.caption || 'Untitled'}</p>
                  <p className="text-xs mt-0.5" style={{ color: '#888' }}>{p.campaign_title}{p.status ? ` · ${p.status}` : ''}</p>
                </div>
              </div>
            ))}
          </div>
        )}

        <button onClick={onAdd}
          className="w-full rounded-xl py-3 text-sm font-semibold text-black mt-2"
          style={{ backgroundColor: PINK }}>
          + Add pipeline item on this day
        </button>
      </div>
    </div>
  )
}

function MonthItems({ items, onOpen }: { items: Item[]; onOpen: (i: Item) => void }) {
  const sorted = [...items].sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'))
  return (
    <div className="space-y-2">
      {sorted.map(it => {
        const cfg = STATUS[it.status]
        return (
          <button key={it.id} onClick={() => onOpen(it)}
            className="w-full rounded-xl p-3 flex items-start gap-3 text-left transition-colors"
            style={{ backgroundColor: '#fff', border: `1px solid ${cfg.border}` }}>
            <span className="shrink-0 w-2.5 h-2.5 rounded-full mt-1.5" style={{ backgroundColor: cfg.dot }} />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate" style={{ color: '#000' }}>{it.title}</p>
              <p className="text-xs mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5" style={{ color: '#666' }}>
                {it.owner && it.owner !== 'Unassigned' && <span>👤 {it.owner}</span>}
                {it.date && <span>📅 {formatShort(it.date)}</span>}
                {it.buildDeadline && <span>🛠 {formatShort(it.buildDeadline)}</span>}
                {it.platform.length > 0 && <span>{it.platform.join(' · ')}</span>}
              </p>
            </div>
            <span className="shrink-0 text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full" style={{ backgroundColor: cfg.bg, color: cfg.text, border: `1px solid ${cfg.border}` }}>
              {cfg.label}
            </span>
          </button>
        )
      })}
    </div>
  )
}

function EditModal({ item, onSave, onDelete, onClose }: {
  item: Item
  onSave: (i: Item) => void
  onDelete?: () => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState<Item>(item)

  function togglePlatform(p: 'Instagram' | 'Instagram Stories' | 'TikTok' | 'YouTube Shorts' | 'Other') {
    setDraft(d => ({
      ...d,
      platform: d.platform.includes(p) ? d.platform.filter(x => x !== p) : [...d.platform, p],
    }))
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.3)' }}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="w-full md:max-w-md bg-white rounded-t-3xl md:rounded-3xl p-5 md:p-6 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">{item.id ? 'Edit item' : 'New item'}</h2>
          <button onClick={onClose} className="w-8 h-8 rounded-full" style={{ color: '#888' }}>✕</button>
        </div>

        <div>
          <label className="text-xs uppercase tracking-widest block mb-1.5" style={{ color: '#888' }}>Title</label>
          <input autoFocus value={draft.title} onChange={e => setDraft(d => ({ ...d, title: e.target.value }))}
            placeholder="What are we making?"
            className="w-full rounded-xl px-4 py-3 text-sm"
            style={{ backgroundColor: 'rgba(0,0,0,0.04)', border: '1px solid rgba(0,0,0,0.1)' }} />
        </div>

        <div>
          <label className="text-xs uppercase tracking-widest block mb-1.5" style={{ color: '#888' }}>Status</label>
          <div className="grid grid-cols-2 gap-1.5">
            {(['brief', 'progress', 'approval', 'done'] as Status[]).map(s => {
              const cfg = STATUS[s]
              const active = draft.status === s
              return (
                <button key={s} onClick={() => setDraft(d => ({ ...d, status: s }))}
                  className="rounded-xl py-2 text-xs font-medium flex items-center justify-center gap-1.5"
                  style={active
                    ? { backgroundColor: cfg.bg, border: `1px solid ${cfg.border}`, color: cfg.text }
                    : { border: '1px solid rgba(0,0,0,0.08)', color: '#666' }}>
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: cfg.dot }} />
                  {cfg.label}
                </button>
              )
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs uppercase tracking-widest block mb-1.5" style={{ color: '#888' }}>Post date</label>
            <input type="date" value={draft.date || ''} onChange={e => setDraft(d => ({ ...d, date: e.target.value || null }))}
              className="w-full rounded-xl px-3 py-2.5 text-sm"
              style={{ backgroundColor: 'rgba(0,0,0,0.04)', border: '1px solid rgba(0,0,0,0.1)' }} />
          </div>
          <div>
            <label className="text-xs uppercase tracking-widest block mb-1.5" style={{ color: '#888' }}>Build by</label>
            <input type="date" value={draft.buildDeadline || ''} onChange={e => setDraft(d => ({ ...d, buildDeadline: e.target.value || null }))}
              className="w-full rounded-xl px-3 py-2.5 text-sm"
              style={{ backgroundColor: 'rgba(0,0,0,0.04)', border: '1px solid rgba(0,0,0,0.1)' }} />
          </div>
        </div>

        <div>
          <label className="text-xs uppercase tracking-widest block mb-1.5" style={{ color: '#888' }}>With</label>
          <select value={draft.owner} onChange={e => setDraft(d => ({ ...d, owner: e.target.value as Owner }))}
            className="w-full rounded-xl px-3 py-2.5 text-sm"
            style={{ backgroundColor: 'rgba(0,0,0,0.04)', border: '1px solid rgba(0,0,0,0.1)' }}>
            {OWNERS.map(o => <option key={o} value={o}>{o}</option>)}
          </select>
        </div>

        <div>
          <label className="text-xs uppercase tracking-widest block mb-1.5" style={{ color: '#888' }}>Platforms</label>
          <div className="flex gap-1.5 flex-wrap">
            {(['Instagram', 'Instagram Stories', 'TikTok', 'YouTube Shorts', 'Other'] as const).map(p => {
              const active = draft.platform.includes(p)
              return (
                <button key={p} onClick={() => togglePlatform(p)}
                  className="px-3 py-1.5 rounded-full text-xs font-medium"
                  style={active
                    ? { backgroundColor: `${PINK}18`, border: `1px solid ${PINK}40`, color: PINK }
                    : { border: '1px solid rgba(0,0,0,0.08)', color: '#666' }}>
                  {p}
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <label className="text-xs uppercase tracking-widest block mb-1.5" style={{ color: '#888' }}>Notes</label>
          <textarea value={draft.notes} onChange={e => setDraft(d => ({ ...d, notes: e.target.value }))}
            placeholder="Brief, references, links"
            rows={3}
            className="w-full rounded-xl px-4 py-2.5 text-sm"
            style={{ backgroundColor: 'rgba(0,0,0,0.04)', border: '1px solid rgba(0,0,0,0.1)' }} />
        </div>

        <div className="flex gap-2 pt-1">
          <button onClick={() => onSave(draft)} disabled={!draft.title.trim()}
            className="flex-1 py-3 rounded-full font-semibold text-black disabled:opacity-40"
            style={{ backgroundColor: PINK }}>
            Save
          </button>
          {onDelete && (
            <button onClick={onDelete}
              className="px-4 py-3 rounded-full text-sm font-medium"
              style={{ border: '1px solid rgba(255,107,107,0.3)', color: '#ff6b6b' }}>
              Delete
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
