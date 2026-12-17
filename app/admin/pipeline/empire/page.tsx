'use client'

// Empire of the Sun content pipeline — test build.
// Stores items in localStorage so Ruth can play with it before we wire it to the DB.
// Mobile-first (compact day cells, swipeable months, bottom sheet detail) with desktop fallback.
// Also pulls in posts from any Supabase campaign titled "Empire…" as read-only reference entries.

import { useEffect, useMemo, useState } from 'react'
import { MediaCarousel } from '@/components/MediaCarousel'
import { supabase } from '@/lib/supabase'

type Status = 'brief' | 'progress' | 'approval' | 'done'
type Owner = 'Luke/Snaps' | 'Pete' | 'Ruth' | 'Unassigned'
type CampaignPostAsset = {
  id: string
  file_url: string
  thumbnail_url: string | null
  file_type: string
}
type CampaignPost = {
  id: string
  caption: string | null
  scheduled_date: string | null
  scheduled_time: string | null   // 'HH:MM' local time
  status: string | null
  platform: string | null
  campaign_id: string
  campaign_title: string
  assets: CampaignPostAsset[]
}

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
  done:     { label: 'Approved',     dot: '#10b981', bg: '#10b98115', border: '#10b98140', text: '#065f46' },
}

const PINK = '#f6a7d7'
const PIPELINE_SLUG = 'empire'

// Supabase row shape → UI Item
type Row = {
  id: string
  title: string
  status: Status
  post_date: string | null
  build_deadline: string | null
  platform: string[]
  owner: string
  notes: string | null
}
function rowToItem(r: Row): Item {
  return {
    id: r.id,
    title: r.title,
    status: r.status,
    date: r.post_date,
    buildDeadline: r.build_deadline,
    platform: (r.platform || []).filter((p): p is Item['platform'][number] =>
      p === 'Instagram' || p === 'Instagram Stories' || p === 'TikTok' || p === 'YouTube Shorts' || p === 'Other'),
    owner: (OWNERS as string[]).includes(r.owner) ? r.owner as Owner : 'Unassigned',
    notes: r.notes || '',
  }
}
function itemToRowPayload(it: Omit<Item, 'id'>, pipelineId: string) {
  return {
    pipeline_id: pipelineId,
    title: it.title,
    status: it.status,
    post_date: it.date,
    build_deadline: it.buildDeadline,
    platform: it.platform,
    owner: it.owner,
    notes: it.notes || null,
  }
}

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

  // ───── Show-day markers (every Empire date on the calendar) ─────
  showDay({ city: 'Auckland, NZ',     venue: 'Spark Arena',            date: '2027-02-19' }),
  showDay({ city: 'Brisbane, AUS',    venue: 'Riverstage',             date: '2027-02-21' }),
  showDay({ city: 'Sydney, AUS',      venue: 'Afterpay',               date: '2027-02-25' }),
  showDay({ city: 'Melbourne, AUS',   venue: 'Sidney Meyer Music Bowl', date: '2027-02-27' }),
  showDay({ city: 'Adelaide, AUS',    venue: 'AEC Arena',              date: '2027-03-02' }),
  showDay({ city: 'Perth, AUS',       venue: 'RAC Arena',              date: '2027-03-06' }),
  showDay({ city: 'Monterrey, MX',    venue: 'Tecate Pal Norte',       date: '2027-03-28' }),
  showDay({ city: 'Indio, CA',        venue: 'Coachella (W1)',         date: '2027-04-11' }),
  showDay({ city: 'Indio, CA',        venue: 'Coachella (W2)',         date: '2027-04-18' }),
  showDay({ city: 'Gulf Shores, AL',  venue: 'Sand In My Boots',       date: '2027-05-23' }),

  // ───── AUS/NZ per-show content (pattern copied from Luis' NA tour checklist) ─────
  // Per show: show-day Story moment, then post-show recap reel + fan interview cutdown
  // the next day (16h turnaround), then VIP/meet & greet edit a day after that.
  // Gaps between all AUS/NZ shows are >1 day so every turnaround is 16h.
  ...showContent({ city: 'Auckland',  venue: 'Spark Arena',             showDate: '2027-02-19' }),
  ...showContent({ city: 'Brisbane',  venue: 'Riverstage',              showDate: '2027-02-21' }),
  ...showContent({ city: 'Sydney',    venue: 'Afterpay',                showDate: '2027-02-25' }),
  ...showContent({ city: 'Melbourne', venue: 'Sidney Meyer Music Bowl', showDate: '2027-02-27' }),
  ...showContent({ city: 'Adelaide',  venue: 'AEC Arena',               showDate: '2027-03-02' }),
  ...showContent({ city: 'Perth',     venue: 'RAC Arena',               showDate: '2027-03-06' }),
]

function showDay({ city, venue, date }: { city: string; venue: string; date: string }): Omit<Item, 'id'> {
  return {
    title: `🎤 SHOW · ${venue} — ${city}`,
    status: 'brief',
    date,
    buildDeadline: null,
    platform: [],
    owner: 'Pete',
    notes: 'Show date marker.',
  }
}

function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00')
  d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}

// Luis' tour content template: 3 recap deliverables per show, same deadline pattern each stop.
// showDate is the night of the show; recap + fan cutdown go out the day after (16h), VIP
// edit goes out the day after that.
function showContent({ city, venue, showDate }: { city: string; venue: string; showDate: string }): Omit<Item, 'id'>[] {
  const dayAfter = addDays(showDate, 1)
  const twoAfter = addDays(showDate, 2)
  return [
    {
      title: `${city} show-day Story moment`,
      status: 'brief',
      date: showDate,
      buildDeadline: showDate,
      platform: ['Instagram Stories'],
      owner: 'Pete',
      notes: `${venue} · live Story pull during show (crowd / intro / confetti).`,
    },
    {
      title: `${city} post-show recap reel`,
      status: 'brief',
      date: dayAfter,
      buildDeadline: dayAfter,
      platform: ['Instagram', 'TikTok', 'YouTube Shorts'],
      owner: 'Pete',
      notes: `${venue} · 16h turnaround from curfew (~3pm next-day deadline). Hero recap of the show.`,
    },
    {
      title: `${city} fan interview cutdown`,
      status: 'brief',
      date: dayAfter,
      buildDeadline: dayAfter,
      platform: ['Instagram', 'TikTok'],
      owner: 'Pete',
      notes: `${venue} · fan interviews filmed 1h before VIP Experience.`,
    },
    {
      title: `${city} VIP / meet & greet edit`,
      status: 'brief',
      date: twoAfter,
      buildDeadline: twoAfter,
      platform: ['Instagram', 'Instagram Stories', 'TikTok'],
      owner: 'Pete',
      notes: `${venue} · VIP + meet & greet moments cut.`,
    },
  ]
}
function todayIso() { return new Date().toISOString().slice(0, 10) }
function startOfMonth(y: number, m: number) { return new Date(y, m, 1) }
function monthName(d: Date) { return d.toLocaleDateString('en-AU', { month: 'long', year: 'numeric' }) }
function formatShort(d: string | null) {
  if (!d) return null
  return new Date(d + 'T00:00:00').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' })
}

export default function EmpirePipelinePage() {
  const [items, setItems] = useState<Item[]>([])
  const [pipelineId, setPipelineId] = useState<string | null>(null)
  const [shareToken, setShareToken] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [campaignPosts, setCampaignPosts] = useState<CampaignPost[]>([])
  const [view, setView] = useState<'cal' | 'list'>('cal')
  const [cursor, setCursor] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() } })
  const [filter, setFilter] = useState<Status | 'all'>('all')
  const [editing, setEditing] = useState<Item | null>(null)
  const [dayDetail, setDayDetail] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [tab, setTab] = useState<'plan' | 'approvals' | 'grid' | 'vibes'>('plan')
  const [references, setReferences] = useState<{ id: string; label: string; url: string; category: string | null; notes: string | null; position: number }[]>([])
  const [newRef, setNewRef] = useState<{ label: string; url: string; category: string; notes: string }>({ label: '', url: '', category: 'style', notes: '' })
  const [viewers, setViewers] = useState<{ id: string; email: string }[]>([])
  const [newViewerEmail, setNewViewerEmail] = useState('')
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulkText, setBulkText] = useState('')
  const [bulkPreview, setBulkPreview] = useState<Omit<Item, 'id'>[] | null>(null)
  const [bulkSaving, setBulkSaving] = useState(false)
  const [dragOverKey, setDragOverKey] = useState<string | null>(null)

  // Load pipeline + items from Supabase
  useEffect(() => {
    (async () => {
      const { data: pipeline, error: pErr } = await supabase
        .from('pipelines')
        .select('id, share_token')
        .eq('slug', PIPELINE_SLUG)
        .single()
      if (pErr || !pipeline) {
        alert('Pipeline not found. Run supabase-pipeline.sql in the Supabase SQL editor first.')
        setLoaded(true)
        return
      }
      setPipelineId(pipeline.id)
      setShareToken(pipeline.share_token)
      const { data: rows } = await supabase
        .from('pipeline_items')
        .select('id, title, status, post_date, build_deadline, platform, owner, notes')
        .eq('pipeline_id', pipeline.id)
      setItems((rows || []).map(r => rowToItem(r as Row)))
      const [{ data: refs }, { data: vws }] = await Promise.all([
        supabase.from('pipeline_references')
          .select('id, label, url, category, notes, position')
          .eq('pipeline_id', pipeline.id)
          .order('position', { ascending: true }),
        supabase.from('pipeline_viewers')
          .select('id, email')
          .eq('pipeline_id', pipeline.id)
          .order('created_at', { ascending: true }),
      ])
      setReferences(refs || [])
      setViewers(vws || [])
      setLoaded(true)
    })()
  }, [])

  async function addReference() {
    if (!pipelineId || !newRef.label.trim() || !newRef.url.trim()) return
    const position = (references[references.length - 1]?.position || 0) + 1
    const { data, error } = await supabase.from('pipeline_references').insert({
      pipeline_id: pipelineId,
      label: newRef.label.trim(),
      url: newRef.url.trim(),
      category: newRef.category || null,
      notes: newRef.notes.trim() || null,
      position,
    }).select('id, label, url, category, notes, position').single()
    if (error) { alert('Add failed: ' + error.message); return }
    setReferences(p => [...p, data])
    setNewRef({ label: '', url: '', category: newRef.category, notes: '' })
  }
  async function deleteReference(id: string) {
    if (!confirm('Delete this vibe?')) return
    const { error } = await supabase.from('pipeline_references').delete().eq('id', id)
    if (error) { alert('Delete failed: ' + error.message); return }
    setReferences(p => p.filter(r => r.id !== id))
  }
  // Also pull in posts from any Supabase campaign titled with "Empire" so Ruth can see the
  // already-approved content calendar on the same grid. These are read-only references.
  useEffect(() => {
    (async () => {
      // Pull in posts from the client-facing "Empire Of The Sun" campaigns only
      // (not the HQ or Internal variants).
      const { data: camps } = await supabase.from('campaigns').select('id, title').is('deleted_at', null).eq('client_name', 'Empire Of The Sun')
      if (!camps?.length) return
      const { data: posts } = await supabase.from('posts')
        .select('id, caption, scheduled_date, scheduled_time, status, platform, campaign_id, post_assets(id, file_url, thumbnail_url, file_type, position)')
        .in('campaign_id', camps.map(c => c.id))
        .is('deleted_at', null)
        .eq('status', 'approved')
      const titleMap = new Map(camps.map(c => [c.id, c.title]))
      setCampaignPosts((posts || []).map(p => {
        const rawAssets = (p.post_assets || []) as Array<CampaignPostAsset & { position: number }>
        const assets = [...rawAssets].sort((a, b) => a.position - b.position)
          .map(a => ({ id: a.id, file_url: a.file_url, thumbnail_url: a.thumbnail_url, file_type: a.file_type }))
        return {
          id: p.id, caption: p.caption, scheduled_date: p.scheduled_date,
          scheduled_time: p.scheduled_time,
          status: p.status,
          platform: p.platform,
          campaign_id: p.campaign_id,
          campaign_title: titleMap.get(p.campaign_id) || 'Campaign',
          assets,
        }
      }))
    })()
  }, [])

  // (Items persist directly through Supabase in saveItem / deleteItem below.)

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
  async function saveItem(it: Item) {
    if (!it.title.trim() || !pipelineId) return
    const payload = itemToRowPayload(it, pipelineId)
    if (!it.id) {
      const { data, error } = await supabase.from('pipeline_items').insert(payload).select('id, title, status, post_date, build_deadline, platform, owner, notes').single()
      if (error) { alert('Save failed: ' + error.message); return }
      setItems(p => [...p, rowToItem(data as Row)])
    } else {
      const { error } = await supabase.from('pipeline_items').update(payload).eq('id', it.id)
      if (error) { alert('Save failed: ' + error.message); return }
      setItems(p => p.map(x => x.id === it.id ? it : x))
    }
    setEditing(null)
  }
  async function deleteItem(id: string) {
    if (!confirm('Delete this item?')) return
    const { error } = await supabase.from('pipeline_items').delete().eq('id', id)
    if (error) { alert('Delete failed: ' + error.message); return }
    setItems(p => p.filter(x => x.id !== id))
    setEditing(null)
  }
  // --- Drag & drop: move a pipeline item or a campaign post to a new day ---
  async function moveItemToDate(itemId: string, newDate: string) {
    const prev = items.find(x => x.id === itemId)
    if (!prev || prev.date === newDate) return
    setItems(p => p.map(x => x.id === itemId ? { ...x, date: newDate } : x))
    const { error } = await supabase.from('pipeline_items').update({ post_date: newDate }).eq('id', itemId)
    if (error) {
      alert('Move failed: ' + error.message)
      setItems(p => p.map(x => x.id === itemId ? prev : x))
    }
  }
  async function moveCampaignPostToDate(postId: string, newDate: string) {
    const prev = campaignPosts.find(p => p.id === postId)
    if (!prev || prev.scheduled_date === newDate) return
    setCampaignPosts(p => p.map(x => x.id === postId ? { ...x, scheduled_date: newDate } : x))
    const { error } = await supabase.from('posts').update({ scheduled_date: newDate }).eq('id', postId)
    if (error) {
      alert('Move failed: ' + error.message)
      setCampaignPosts(p => p.map(x => x.id === postId ? prev : x))
    }
  }
  function handleDrop(e: React.DragEvent, newDate: string) {
    e.preventDefault()
    const raw = e.dataTransfer.getData('application/pipeline-drag')
    if (!raw) return
    try {
      const { kind, id } = JSON.parse(raw) as { kind: 'item' | 'post'; id: string }
      if (kind === 'item') moveItemToDate(id, newDate)
      else if (kind === 'post') moveCampaignPostToDate(id, newDate)
    } catch { /* bad payload — ignore */ }
  }
  // --- Edit campaign posts (caption, scheduled_date, status) from the pipeline view ---
  const [editingPost, setEditingPost] = useState<CampaignPost | null>(null)
  async function saveCampaignPost(updated: CampaignPost) {
    const { error } = await supabase.from('posts').update({
      caption: updated.caption,
      scheduled_date: updated.scheduled_date,
      scheduled_time: updated.scheduled_time,
      status: updated.status,
      // If date/time changed we want a fresh reminder to fire, not the already-sent one.
      reminder_sent_at: null,
    }).eq('id', updated.id)
    if (error) { alert('Save failed: ' + error.message); return }
    setCampaignPosts(p => p.map(x => x.id === updated.id ? updated : x))
    setEditingPost(null)
  }
  async function loadSeedData() {
    if (!pipelineId) return
    if (items.length > 0 && !confirm(`This will replace your ${items.length} current items with the seed data. Continue?`)) return
    // Wipe current items, insert seed
    await supabase.from('pipeline_items').delete().eq('pipeline_id', pipelineId)
    const payloads = SEED_ITEMS.map(s => itemToRowPayload(s, pipelineId))
    const { data, error } = await supabase.from('pipeline_items').insert(payloads).select('id, title, status, post_date, build_deadline, platform, owner, notes')
    if (error) { alert('Seed failed: ' + error.message); return }
    setItems((data || []).map(r => rowToItem(r as Row)))
  }
  async function copyShareLink() {
    const url = `${window.location.origin}/pipeline/${PIPELINE_SLUG}`
    await navigator.clipboard.writeText(url)
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  // Parse a pasted block of lines into draft items. Very forgiving — tries a few formats:
  //   "Feb 19 - Spark Arena // Auckland, NZ"
  //   "2027-02-19 | Spark Arena — Auckland, NZ"
  //   "Feb 19 — Spark Arena // Auckland, NZ"
  // Default status: brief · default owner: Pete · platform: none. Edit per row after.
  function parseBulk(text: string): Omit<Item, 'id'>[] {
    const months: Record<string, number> = {
      jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
    }
    const defaultYear = new Date().getFullYear() + 1 // if year not given, assume next year (safer for forward-looking items)
    const out: Omit<Item, 'id'>[] = []
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim().replace(/^[-*·•]\s*/, '')
      if (!line) continue
      let date: string | null = null
      let rest = line

      // Try ISO date at start
      const iso = line.match(/^(\d{4}-\d{2}-\d{2})\b[\s\-|·—]*(.*)$/)
      if (iso) {
        date = iso[1]; rest = iso[2]
      } else {
        // Try "Mon DD" or "Mon DD YYYY"
        const m = line.match(/^(\w{3,9})\s+(\d{1,2})(?:\s+(\d{4}))?\b[\s\-|·—]*(.*)$/)
        if (m) {
          const monthIdx = months[m[1].slice(0, 3).toLowerCase()]
          if (monthIdx !== undefined) {
            const d = parseInt(m[2], 10)
            const y = m[3] ? parseInt(m[3], 10) : defaultYear
            date = `${y}-${String(monthIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
            rest = m[4]
          }
        }
      }
      // Build title from "rest". Prefer " // " as venue/city split; render as "Venue — City".
      let title = rest
        .replace(/\s*\/\/\s*/g, ' — ')
        .replace(/\s{2,}/g, ' ')
        .trim()
      if (!title) continue
      out.push({
        title,
        status: 'brief',
        date,
        buildDeadline: null,
        platform: [],
        owner: 'Pete',
        notes: '',
      })
    }
    return out
  }
  async function saveBulk() {
    if (!pipelineId || !bulkPreview?.length) return
    setBulkSaving(true)
    const payloads = bulkPreview.map(it => itemToRowPayload(it, pipelineId))
    const { data, error } = await supabase.from('pipeline_items').insert(payloads).select('id, title, status, post_date, build_deadline, platform, owner, notes')
    setBulkSaving(false)
    if (error) { alert('Bulk add failed: ' + error.message); return }
    setItems(p => [...p, ...(data || []).map(r => rowToItem(r as Row))])
    setBulkText(''); setBulkPreview(null); setBulkOpen(false)
  }
  async function addViewer() {
    if (!pipelineId) return
    const em = newViewerEmail.trim().toLowerCase()
    if (!em) return
    const { data, error } = await supabase.from('pipeline_viewers').insert({ pipeline_id: pipelineId, email: em }).select('id, email').single()
    if (error) { alert('Add failed: ' + error.message); return }
    setViewers(p => [...p, data])
    setNewViewerEmail('')
  }
  async function deleteViewer(id: string) {
    if (!confirm('Remove this viewer?')) return
    const { error } = await supabase.from('pipeline_viewers').delete().eq('id', id)
    if (error) { alert('Delete failed: ' + error.message); return }
    setViewers(p => p.filter(v => v.id !== id))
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
      <div className="max-w-6xl mx-auto px-4 pt-6 md:px-8 md:pt-10">
        <div className="flex items-start justify-between gap-3 mb-6">
          <div>
            <p className="text-xs uppercase tracking-widest" style={{ color: '#888' }}>Pipeline</p>
            <h1 className="text-2xl font-bold" style={{ color: PINK }}>Empire of the Sun</h1>
          </div>
          <div className="flex flex-col gap-2 items-end">
            <div className="flex gap-2 flex-wrap justify-end">
              <button onClick={copyShareLink}
                className="shrink-0 px-4 py-2 rounded-full text-sm font-medium"
                style={{ border: `1px solid ${PINK}`, color: PINK }}>
                {copied ? '✓ Link copied' : '🔗 Copy client link'}
              </button>
              <button onClick={() => { setBulkText(''); setBulkPreview(null); setBulkOpen(true) }}
                className="shrink-0 px-4 py-2 rounded-full text-sm font-medium"
                style={{ border: '1px solid rgba(0,0,0,0.15)', color: '#333' }}>
                📋 Bulk add
              </button>
              <button onClick={() => newItem(null)}
                className="shrink-0 px-4 py-2 rounded-full text-sm font-semibold text-black"
                style={{ backgroundColor: PINK }}>+ New</button>
            </div>
            <button onClick={loadSeedData}
              className="shrink-0 text-[10px] px-2.5 py-1 rounded-full"
              style={{ border: '1px solid rgba(0,0,0,0.1)', color: '#888' }}>
              {items.length === 0 ? 'Load test data' : 'Reset to test data'}
            </button>
          </div>
        </div>

        {/* Viewers allowlist — persistent panel, same as Reviewers on a campaign */}
        <div className="rounded-2xl p-4 mb-5" style={{ border: '1px solid rgba(0,0,0,0.08)', backgroundColor: '#fafafa' }}>
          <div className="flex items-center justify-between mb-2">
            <div>
              <p className="text-xs uppercase tracking-widest" style={{ color: '#888' }}>Viewers</p>
              <p className="text-[11px]" style={{ color: '#888' }}>Each client signs in at <span className="font-mono">/pipeline/{PIPELINE_SLUG}</span> with their email. Only emails below can see it.</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5 mb-3">
            {viewers.map(v => (
              <span key={v.id} className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full"
                style={{ backgroundColor: '#fff', border: '1px solid rgba(0,0,0,0.1)' }}>
                {v.email}
                <button onClick={() => deleteViewer(v.id)} style={{ color: '#aaa' }} aria-label="Remove">✕</button>
              </span>
            ))}
            {viewers.length === 0 && <span className="text-xs italic" style={{ color: '#aaa' }}>No viewers yet.</span>}
          </div>
          <form onSubmit={e => { e.preventDefault(); addViewer() }} className="flex gap-2">
            <input type="email" value={newViewerEmail} onChange={e => setNewViewerEmail(e.target.value)}
              placeholder="client@email.com"
              className="flex-1 rounded-xl px-3 py-2 text-sm"
              style={{ backgroundColor: '#fff', border: '1px solid rgba(0,0,0,0.1)' }} />
            <button type="submit" disabled={!newViewerEmail.trim()}
              className="px-4 py-2 rounded-xl text-sm font-semibold text-black disabled:opacity-40"
              style={{ backgroundColor: PINK }}>+ Add</button>
          </form>
        </div>

        {/* Tab switcher: Plan | Approvals | Grid | References */}
        <div className="flex gap-1 mb-5 border-b overflow-x-auto" style={{ borderColor: 'rgba(0,0,0,0.08)' }}>
          {([
            { id: 'plan' as const, label: '📅 Plan' },
            { id: 'approvals' as const, label: '✅ Approvals' },
            { id: 'grid' as const, label: '▦ Feed grid' },
            { id: 'vibes' as const, label: '🎨 References', count: references.length },
          ]).map(t => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className="px-4 py-2 text-sm font-medium -mb-px border-b-2 whitespace-nowrap"
              style={tab === t.id
                ? { borderColor: PINK, color: '#000' }
                : { borderColor: 'transparent', color: '#888' }}>
              {t.label}{t.count !== undefined ? ` (${t.count})` : ''}
            </button>
          ))}
        </div>

        {tab === 'approvals' ? (
          <AdminApprovalsPanel campaignPosts={campaignPosts} onStatusChange={(id, status, feedback) => {
            setCampaignPosts(p => p.map(x => x.id === id ? { ...x, status } : x))
            // best-effort — if the parent list wants richer updates, we could refetch here
            void feedback
          }} />
        ) : tab === 'vibes' ? (
          <VibesEditor refs={references} newRef={newRef} setNewRef={setNewRef} onAdd={addReference} onDelete={deleteReference} />
        ) : tab === 'grid' ? (
          <FeedGrid items={items} campaignPosts={campaignPosts} />
        ) : (
          <>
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
                const isDragOver = dragOverKey === key
                return (
                  <button key={key}
                    onClick={() => totalCount > 0 ? setDayDetail(key) : newItem(key)}
                    onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (dragOverKey !== key) setDragOverKey(key) }}
                    onDragLeave={() => { if (dragOverKey === key) setDragOverKey(null) }}
                    onDrop={(e) => { setDragOverKey(null); handleDrop(e, key) }}
                    className="rounded-lg p-2 relative overflow-hidden text-left transition-colors flex flex-col gap-1.5"
                    style={{
                      minHeight: '150px',
                      border: `1px solid ${isDragOver ? PINK : isToday ? PINK : 'rgba(0,0,0,0.08)'}`,
                      backgroundColor: isDragOver ? `${PINK}25` : isToday ? `${PINK}08` : '#fff',
                      boxShadow: isDragOver ? `0 0 0 2px ${PINK}` : undefined,
                    }}>
                    <div className="relative text-sm font-semibold leading-none" style={{ color: isToday ? PINK : '#333' }}>{d}</div>
                    <div className="relative flex flex-col gap-1 flex-1 overflow-hidden">
                      {dayItems.slice(0, 3).map(it => {
                        const cfg = STATUS[it.status]
                        return (
                          <div key={it.id} draggable
                            onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('application/pipeline-drag', JSON.stringify({ kind: 'item', id: it.id })) }}
                            className="rounded px-1.5 py-1 text-[11px] leading-snug cursor-move"
                            style={{
                              backgroundColor: cfg.bg, color: cfg.text, border: `1px solid ${cfg.border}`,
                              display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                            }}>
                            {it.title}
                          </div>
                        )
                      })}
                      {dayCampaignPosts.slice(0, Math.max(0, 3 - dayItems.length)).map(p => (
                        <div key={p.id} draggable
                          onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('application/pipeline-drag', JSON.stringify({ kind: 'post', id: p.id })) }}
                          className="rounded px-1.5 py-1 text-[11px] leading-snug italic cursor-move"
                          style={{
                            backgroundColor: 'rgba(0,0,0,0.04)', color: '#666', border: '1px dashed rgba(0,0,0,0.15)',
                            display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                          }}
                          title={`From ${p.campaign_title} — drag to another day to reschedule`}>
                          📎 {p.caption || 'Untitled'}
                        </div>
                      ))}
                      {totalCount > 3 && (
                        <div
                          role="link"
                          onClick={(e) => { e.stopPropagation(); setDayDetail(key) }}
                          className="text-[10px] px-0.5 font-medium cursor-pointer"
                          style={{ color: PINK }}>
                          +{totalCount - 3} more
                        </div>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>

            {/* Below-calendar: list of items in the viewed month */}
            <h3 className="text-xs uppercase tracking-widest mt-6 mb-2" style={{ color: '#888' }}>This month</h3>
            <MonthItems
              items={visible.filter(i => i.date && i.date.startsWith(`${cursor.y}-${String(cursor.m + 1).padStart(2, '0')}`))}
              campaignPosts={campaignPosts.filter(p => p.scheduled_date && p.scheduled_date.startsWith(`${cursor.y}-${String(cursor.m + 1).padStart(2, '0')}`))}
              onOpen={setEditing}
              onOpenPost={setEditingPost} />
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
          </>
        )}
      </div>

      {/* Day-detail sheet — shows every item + campaign post on a date so you can pick one */}
      {dayDetail && (
        <DayDetailSheet
          dateKey={dayDetail}
          items={byDate.get(dayDetail) || []}
          campaignPosts={campaignByDate.get(dayDetail) || []}
          onPickItem={(it) => { setDayDetail(null); setEditing(it) }}
          onPickPost={(p) => { setDayDetail(null); setEditingPost(p) }}
          onAdd={() => { setDayDetail(null); newItem(dayDetail) }}
          onClose={() => setDayDetail(null)}
        />
      )}

      {/* Edit modal — bottom sheet on mobile, centered on desktop */}
      {editing && (
        <EditModal item={editing} onSave={saveItem} onDelete={editing.id ? () => deleteItem(editing.id) : undefined} onClose={() => setEditing(null)} />
      )}

      {/* Edit a campaign post (caption / date / status) straight from the pipeline */}
      {editingPost && (
        <CampaignPostEditModal post={editingPost} onSave={saveCampaignPost} onClose={() => setEditingPost(null)} />
      )}

      {/* Bulk-add modal — paste a list, review, save */}
      {bulkOpen && (
        <BulkAddModal
          text={bulkText}
          setText={setBulkText}
          preview={bulkPreview}
          setPreview={setBulkPreview}
          parse={parseBulk}
          saving={bulkSaving}
          onSave={saveBulk}
          onClose={() => { setBulkOpen(false); setBulkPreview(null) }}
        />
      )}

      <p className="fixed bottom-2 left-0 right-0 text-center text-[10px]" style={{ color: '#aaa' }}>
        Test mode — items saved only to this browser.
      </p>
    </div>
  )
}

function DayDetailSheet({ dateKey, items, campaignPosts, onPickItem, onPickPost, onAdd, onClose }: {
  dateKey: string
  items: Item[]
  campaignPosts: CampaignPost[]
  onPickItem: (i: Item) => void
  onPickPost: (p: CampaignPost) => void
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
              <button key={p.id} onClick={() => onPickPost(p)}
                className="w-full rounded-xl p-3 flex items-start gap-3 text-left transition-opacity hover:opacity-80"
                style={{ backgroundColor: 'rgba(0,0,0,0.03)', border: '1px dashed rgba(0,0,0,0.15)' }}>
                <span className="shrink-0 text-base">📎</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm italic" style={{ color: '#333' }}>{p.caption || 'Untitled'}</p>
                  <p className="text-xs mt-0.5" style={{ color: '#888' }}>{p.campaign_title}{p.status ? ` · ${p.status}` : ''}</p>
                </div>
                <span className="shrink-0 text-xs" style={{ color: '#aaa' }}>Edit ›</span>
              </button>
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

type MonthRow =
  | { kind: 'item'; date: string | null; item: Item }
  | { kind: 'post'; date: string | null; post: CampaignPost }

function MonthItems({ items, campaignPosts = [], onOpen, onOpenPost }: {
  items: Item[]
  campaignPosts?: CampaignPost[]
  onOpen: (i: Item) => void
  onOpenPost?: (p: CampaignPost) => void
}) {
  const rows: MonthRow[] = [
    ...items.map(it => ({ kind: 'item' as const, date: it.date, item: it })),
    ...campaignPosts.map(p => ({ kind: 'post' as const, date: p.scheduled_date, post: p })),
  ].sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'))
  return (
    <div className="space-y-2">
      {rows.map(row => {
        if (row.kind === 'item') {
          const it = row.item
          const cfg = STATUS[it.status]
          return (
            <button key={`i-${it.id}`} onClick={() => onOpen(it)}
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
        }
        const p = row.post
        return (
          <button key={`p-${p.id}`} onClick={() => onOpenPost?.(p)}
            className="w-full rounded-xl p-3 flex items-start gap-3 text-left transition-colors"
            style={{ backgroundColor: 'rgba(0,0,0,0.03)', border: '1px dashed rgba(0,0,0,0.15)' }}>
            <span className="shrink-0 text-base mt-0.5">📎</span>
            <div className="flex-1 min-w-0">
              <p className="text-sm italic truncate" style={{ color: '#333' }}>{p.caption || 'Untitled'}</p>
              <p className="text-xs mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5" style={{ color: '#666' }}>
                {p.scheduled_date && <span>📅 {formatShort(p.scheduled_date)}</span>}
                <span>{p.campaign_title}</span>
              </p>
            </div>
            <span className="shrink-0 text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full"
              style={{ backgroundColor: 'rgba(0,0,0,0.05)', color: '#666', border: '1px solid rgba(0,0,0,0.1)' }}>
              {p.status || 'pending'}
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

type Ref = { id: string; label: string; url: string; category: string | null; notes: string | null; position: number }

function VibesEditor({ refs, newRef, setNewRef, onAdd, onDelete }: {
  refs: Ref[]
  newRef: { label: string; url: string; category: string; notes: string }
  setNewRef: (v: { label: string; url: string; category: string; notes: string }) => void
  onAdd: () => void
  onDelete: (id: string) => void
}) {
  const groups = new Map<string, Ref[]>()
  for (const r of refs) {
    const k = r.category || 'Other'
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k)!.push(r)
  }

  return (
    <div className="space-y-6">
      {/* Add new reference */}
      <div className="rounded-2xl p-4 space-y-2" style={{ border: '1px solid rgba(0,0,0,0.08)', backgroundColor: '#fafafa' }}>
        <p className="text-xs uppercase tracking-widest" style={{ color: '#888' }}>Add a reference</p>
        <div className="grid gap-2 md:grid-cols-[1fr_1fr_140px_auto]">
          <input value={newRef.label} onChange={e => setNewRef({ ...newRef, label: e.target.value })}
            placeholder="Label (e.g. Stutter videos)"
            className="rounded-xl px-3 py-2 text-sm"
            style={{ backgroundColor: '#fff', border: '1px solid rgba(0,0,0,0.1)' }} />
          <input value={newRef.url} onChange={e => setNewRef({ ...newRef, url: e.target.value })}
            placeholder="https://…"
            className="rounded-xl px-3 py-2 text-sm"
            style={{ backgroundColor: '#fff', border: '1px solid rgba(0,0,0,0.1)' }} />
          <select value={newRef.category} onChange={e => setNewRef({ ...newRef, category: e.target.value })}
            className="rounded-xl px-3 py-2 text-sm"
            style={{ backgroundColor: '#fff', border: '1px solid rgba(0,0,0,0.1)' }}>
            <option value="style">Style</option>
            <option value="resource">Resource</option>
            <option value="press">Press</option>
            <option value="">Other</option>
          </select>
          <button onClick={onAdd}
            disabled={!newRef.label.trim() || !newRef.url.trim()}
            className="px-4 py-2 rounded-xl text-sm font-semibold text-black disabled:opacity-40"
            style={{ backgroundColor: PINK }}>Add</button>
        </div>
        <textarea value={newRef.notes} onChange={e => setNewRef({ ...newRef, notes: e.target.value })}
          placeholder="Notes (optional) — e.g. &quot;Sent by Maya, approved for IG only&quot; or &quot;Rejected — too close to our last post&quot;"
          rows={2}
          className="w-full rounded-xl px-3 py-2 text-sm"
          style={{ backgroundColor: '#fff', border: '1px solid rgba(0,0,0,0.1)' }} />
      </div>

      {refs.length === 0 ? (
        <p className="text-sm py-10 text-center" style={{ color: '#888' }}>No references yet — add one above.</p>
      ) : (
        [...groups.entries()].map(([cat, list]) => (
          <div key={cat}>
            <h3 className="text-xs uppercase tracking-widest mb-3" style={{ color: '#888' }}>
              {cat === 'style' ? 'Style references' : cat === 'resource' ? 'Resources' : cat === 'press' ? 'Press' : cat}
            </h3>
            <div className="grid gap-2 md:grid-cols-2">
              {list.map(r => {
                let host = r.url
                try { host = new URL(r.url).hostname.replace('www.', '') } catch {}
                return (
                  <div key={r.id} className="rounded-xl p-3 flex items-start gap-3"
                    style={{ backgroundColor: '#fff', border: '1px solid rgba(0,0,0,0.08)' }}>
                    <a href={r.url} target="_blank" rel="noreferrer" className="flex items-start gap-3 flex-1 min-w-0 hover:opacity-80">
                      <span className="shrink-0 text-lg">🔗</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium" style={{ color: '#000' }}>{r.label}</p>
                        <p className="text-xs mt-0.5 truncate" style={{ color: PINK }}>{host}</p>
                        {r.notes && <p className="text-xs mt-1 whitespace-pre-wrap" style={{ color: '#666' }}>{r.notes}</p>}
                      </div>
                    </a>
                    <button onClick={() => onDelete(r.id)}
                      className="shrink-0 text-xs px-2 py-1 rounded-full"
                      style={{ color: '#888', border: '1px solid rgba(0,0,0,0.1)' }}>✕</button>
                  </div>
                )
              })}
            </div>
          </div>
        ))
      )}
    </div>
  )
}

function ViewersEditor({ viewers, newEmail, setNewEmail, onAdd, onDelete, slug }: {
  viewers: { id: string; email: string }[]
  newEmail: string
  setNewEmail: (v: string) => void
  onAdd: () => void
  onDelete: (id: string) => void
  slug: string
}) {
  const shareUrl = typeof window !== 'undefined' ? `${window.location.origin}/pipeline/${slug}` : `/pipeline/${slug}`
  return (
    <div className="space-y-6">
      <div className="rounded-2xl p-4 text-sm" style={{ backgroundColor: `${PINK}10`, border: `1px solid ${PINK}40`, color: '#555' }}>
        Clients sign in at <strong className="font-mono text-xs">{shareUrl}</strong> with their email. They get a magic link; after they click it, they see the pipeline. Only the emails below are allowed.
      </div>

      <div className="rounded-2xl p-4 space-y-2" style={{ border: '1px solid rgba(0,0,0,0.08)', backgroundColor: '#fafafa' }}>
        <p className="text-xs uppercase tracking-widest" style={{ color: '#888' }}>Add a viewer</p>
        <div className="grid gap-2 md:grid-cols-[1fr_auto]">
          <input type="email" value={newEmail} onChange={e => setNewEmail(e.target.value)}
            placeholder="client@email.com"
            className="rounded-xl px-3 py-2 text-sm"
            style={{ backgroundColor: '#fff', border: '1px solid rgba(0,0,0,0.1)' }} />
          <button onClick={onAdd}
            disabled={!newEmail.trim()}
            className="px-4 py-2 rounded-xl text-sm font-semibold text-black disabled:opacity-40"
            style={{ backgroundColor: PINK }}>Add viewer</button>
        </div>
      </div>

      {viewers.length === 0 ? (
        <p className="text-sm py-10 text-center" style={{ color: '#888' }}>No viewers yet — add one above.</p>
      ) : (
        <div className="space-y-2">
          {viewers.map(v => (
            <div key={v.id} className="rounded-xl p-3 flex items-center justify-between gap-3"
              style={{ backgroundColor: '#fff', border: '1px solid rgba(0,0,0,0.08)' }}>
              <span className="text-sm">{v.email}</span>
              <button onClick={() => onDelete(v.id)}
                className="text-xs px-3 py-1 rounded-full"
                style={{ color: '#888', border: '1px solid rgba(0,0,0,0.1)' }}>Remove</button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function BulkAddModal({ text, setText, preview, setPreview, parse, saving, onSave, onClose }: {
  text: string
  setText: (v: string) => void
  preview: Omit<Item, 'id'>[] | null
  setPreview: (v: Omit<Item, 'id'>[] | null) => void
  parse: (t: string) => Omit<Item, 'id'>[]
  saving: boolean
  onSave: () => void
  onClose: () => void
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.3)' }}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="w-full md:max-w-2xl bg-white rounded-t-3xl md:rounded-3xl p-5 md:p-6 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold">Bulk add to calendar</h2>
            <p className="text-xs mt-0.5" style={{ color: '#888' }}>One item per line. Date + title, separated by a dash, pipe, or em-dash.</p>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full" style={{ color: '#888' }}>✕</button>
        </div>

        <div>
          <label className="text-xs uppercase tracking-widest block mb-1.5" style={{ color: '#888' }}>Paste your list</label>
          <textarea value={text} onChange={e => setText(e.target.value)}
            rows={8}
            placeholder={`Feb 19 - Spark Arena // Auckland, NZ\nFeb 21 - Riverstage // Brisbane, AUS\n2027-03-28 | Tecate Pal Norte // Monterrey, MX`}
            className="w-full rounded-xl px-3 py-2.5 text-sm font-mono"
            style={{ backgroundColor: 'rgba(0,0,0,0.04)', border: '1px solid rgba(0,0,0,0.1)' }} />
          <p className="text-[11px] mt-1" style={{ color: '#888' }}>
            Accepts <code>Feb 19 - ...</code>, <code>Feb 19 2027 - ...</code>, or <code>2027-02-19 | ...</code>. Year defaults to {new Date().getFullYear() + 1}. Status brief · owner Pete.
          </p>
        </div>

        <div className="flex gap-2">
          <button onClick={() => setPreview(parse(text))}
            disabled={!text.trim()}
            className="px-4 py-2 rounded-full text-sm font-medium disabled:opacity-40"
            style={{ border: '1px solid rgba(0,0,0,0.15)', color: '#333' }}>
            Preview
          </button>
          {preview && preview.length > 0 && (
            <button onClick={onSave} disabled={saving}
              className="px-4 py-2 rounded-full text-sm font-semibold text-black disabled:opacity-40"
              style={{ backgroundColor: PINK }}>
              {saving ? 'Adding…' : `Add ${preview.length} to calendar`}
            </button>
          )}
        </div>

        {preview && preview.length === 0 && (
          <p className="text-sm" style={{ color: '#ef4444' }}>Couldn&apos;t parse any items — check the format.</p>
        )}

        {preview && preview.length > 0 && (
          <div>
            <p className="text-xs uppercase tracking-widest mb-2" style={{ color: '#888' }}>Preview ({preview.length})</p>
            <div className="space-y-1.5 max-h-80 overflow-y-auto">
              {preview.map((it, i) => (
                <div key={i} className="rounded-xl px-3 py-2 text-sm flex items-center gap-3"
                  style={{ border: '1px solid rgba(0,0,0,0.08)' }}>
                  <span className="text-xs font-mono shrink-0" style={{ color: PINK, minWidth: '88px' }}>
                    {it.date || 'No date'}
                  </span>
                  <span className="flex-1 min-w-0 truncate">{it.title}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function CampaignPostEditModal({ post, onSave, onClose }: {
  post: CampaignPost
  onSave: (p: CampaignPost) => void | Promise<void>
  onClose: () => void
}) {
  const [draft, setDraft] = useState<CampaignPost>(post)
  const [saving, setSaving] = useState(false)
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    await onSave(draft)
    setSaving(false)
  }
  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center p-0 md:p-4" style={{ backgroundColor: 'rgba(0,0,0,0.4)' }} onClick={onClose}>
      <form onSubmit={submit} onClick={e => e.stopPropagation()}
        className="w-full md:max-w-md bg-white rounded-t-3xl md:rounded-3xl p-5 md:p-6 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[10px] uppercase tracking-widest" style={{ color: '#888' }}>Edit post · {draft.campaign_title}</p>
            <h2 className="text-base font-bold mt-0.5" style={{ color: '#000' }}>From the approved campaign</h2>
          </div>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-full" style={{ color: '#888' }}>✕</button>
        </div>
        {draft.assets[0] && (
          <div className="rounded-xl overflow-hidden" style={{ backgroundColor: '#f2f2f2', aspectRatio: '1 / 1' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={(draft.assets[0].file_type === 'video' ? draft.assets[0].thumbnail_url : draft.assets[0].file_url) || ''} alt="" className="w-full h-full object-cover" />
          </div>
        )}
        <label className="block">
          <span className="text-[10px] uppercase tracking-widest" style={{ color: '#888' }}>Caption</span>
          <textarea value={draft.caption || ''} onChange={e => setDraft({ ...draft, caption: e.target.value })}
            rows={4} className="w-full mt-1 rounded-xl px-3 py-2 text-sm focus:outline-none"
            style={{ backgroundColor: 'rgba(0,0,0,0.04)', border: '1px solid rgba(0,0,0,0.1)', color: '#000' }} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-[10px] uppercase tracking-widest" style={{ color: '#888' }}>Scheduled date</span>
            <input type="date" value={draft.scheduled_date || ''} onChange={e => setDraft({ ...draft, scheduled_date: e.target.value || null })}
              className="w-full mt-1 rounded-xl px-3 py-2 text-sm focus:outline-none"
              style={{ backgroundColor: 'rgba(0,0,0,0.04)', border: '1px solid rgba(0,0,0,0.1)', color: '#000' }} />
          </label>
          <label className="block">
            <span className="text-[10px] uppercase tracking-widest" style={{ color: '#888' }}>Time</span>
            <input type="time" value={draft.scheduled_time || ''} onChange={e => setDraft({ ...draft, scheduled_time: e.target.value || null })}
              className="w-full mt-1 rounded-xl px-3 py-2 text-sm focus:outline-none"
              style={{ backgroundColor: 'rgba(0,0,0,0.04)', border: '1px solid rgba(0,0,0,0.1)', color: '#000' }} />
          </label>
        </div>
        <p className="text-[10px]" style={{ color: '#888' }}>Time appears in the daily morning digest email so you know when each post goes out.</p>
        <label className="block">
          <span className="text-[10px] uppercase tracking-widest" style={{ color: '#888' }}>Status</span>
          <select value={draft.status || ''} onChange={e => setDraft({ ...draft, status: e.target.value || null })}
            className="w-full mt-1 rounded-xl px-3 py-2 text-sm focus:outline-none"
            style={{ backgroundColor: 'rgba(0,0,0,0.04)', border: '1px solid rgba(0,0,0,0.1)', color: '#000' }}>
            <option value="">Pending (no review yet)</option>
            <option value="approved">Approved</option>
            <option value="changes_requested">Changes requested</option>
            <option value="rejected">Rejected</option>
          </select>
        </label>
        <div className="flex gap-2 pt-2">
          <button type="button" onClick={onClose} className="flex-1 py-3 rounded-full text-sm font-medium"
            style={{ border: '1px solid rgba(0,0,0,0.1)', color: '#666' }}>Cancel</button>
          <button type="submit" disabled={saving}
            className="flex-1 py-3 rounded-full text-sm font-semibold text-black disabled:opacity-40"
            style={{ backgroundColor: PINK }}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </div>
  )
}

function FeedGrid({ items: _items, campaignPosts }: { items: Item[]; campaignPosts: CampaignPost[] }) {
  // Instagram feed preview — approved IG posts only, newest first.
  const tiles = campaignPosts
    .filter(p => {
      if (!p.scheduled_date || p.status !== 'approved') return false
      try {
        const arr = JSON.parse(p.platform || '[]') as string[]
        return arr.includes('Instagram')
      } catch { return false }
    })
    .sort((a, b) => (b.scheduled_date || '').localeCompare(a.scheduled_date || ''))

  if (tiles.length === 0) {
    return <p className="text-sm py-10 text-center" style={{ color: '#888' }}>No approved Instagram posts yet.</p>
  }
  return (
    <div>
      <p className="text-xs mb-3" style={{ color: '#888' }}>
        Instagram feed preview — approved posts only, newest first.
      </p>
      <div className="grid grid-cols-3 gap-0.5" style={{ maxWidth: 560 }}>
        {tiles.map(post => {
          const asset = post.assets[0]
          const thumb = asset?.file_type === 'video' ? asset.thumbnail_url : asset?.file_url
          return (
            <div key={post.id} className="aspect-square relative overflow-hidden" style={{ backgroundColor: '#f2f2f2' }}>
              {thumb ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={thumb} alt="" className="absolute inset-0 w-full h-full object-cover" />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center text-[10px]" style={{ color: '#aaa' }}>No image</div>
              )}
              {post.assets.length > 1 && (
                <div className="absolute top-1.5 right-1.5 text-white text-[10px] font-semibold drop-shadow">⧉</div>
              )}
              {asset?.file_type === 'video' && (
                <div className="absolute top-1.5 right-1.5 text-white text-[12px] drop-shadow">▶</div>
              )}
              {post.scheduled_date && (
                <div className="absolute bottom-1 left-1 text-[9px] font-semibold px-1 py-0.5 rounded"
                  style={{ color: '#000', backgroundColor: 'rgba(255,255,255,0.9)' }}>
                  {new Date(post.scheduled_date + 'T00:00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}
                </div>
              )}
            </div>
          )
        })}
      </div>
      <p className="text-[11px] mt-3" style={{ color: '#aaa' }}>
        {tiles.length} approved Instagram post{tiles.length === 1 ? '' : 's'}
      </p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Admin Approvals panel — admin override mode for the pipeline's linked posts.
// Admin actions write directly to posts.status (same pattern as the admin branch
// of /review/campaign/[id]) and leave the client-reviewer math untouched.
// ---------------------------------------------------------------------------
function AdminApprovalsPanel({ campaignPosts, onStatusChange }: {
  campaignPosts: CampaignPost[]
  onStatusChange: (postId: string, status: string | null, feedback: string | null) => void
}) {
  const [feedback, setFeedback] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState<Record<string, boolean>>({})
  const [toast, setToast] = useState<{ kind: 'approved' | 'changes_requested' | 'rejected'; postIndex: number } | null>(null)

  const sorted = [...campaignPosts].sort((a, b) => (a.scheduled_date || '9999').localeCompare(b.scheduled_date || '9999'))
  if (sorted.length === 0) return <p className="text-sm py-10 text-center" style={{ color: '#888' }}>No linked campaign posts yet.</p>

  async function act(postId: string, status: string | null) {
    const fb = (feedback[postId] || '').trim()
    if ((status === 'changes_requested' || status === 'rejected') && !fb) {
      alert('Please write a note explaining the change.')
      return
    }
    setSubmitting(s => ({ ...s, [postId]: true }))
    const { error } = await supabase.from('posts').update({ status, feedback: fb || null }).eq('id', postId)
    setSubmitting(s => ({ ...s, [postId]: false }))
    if (error) { alert('Save failed: ' + error.message); return }
    onStatusChange(postId, status, fb || null)
    if (status === 'approved' || status === 'changes_requested' || status === 'rejected') {
      const idx = sorted.findIndex(p => p.id === postId)
      setToast({ kind: status, postIndex: idx >= 0 ? idx + 1 : 0 })
      setTimeout(() => setToast(null), 3500)
    }
    fetch('/api/notify-approval', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ postId, status, reviewerName: 'admin override', feedback: fb || null }),
    }).catch(() => {})
  }

  const toastCopy = toast && (
    toast.kind === 'approved' ? { icon: '✓', title: 'Approved', msg: `Post ${toast.postIndex} marked approved.`, border: `${PINK}80`, color: PINK }
    : toast.kind === 'changes_requested' ? { icon: '⚡', title: 'Changes requested', msg: `Post ${toast.postIndex} — feedback saved.`, border: '#ff6b6b80', color: '#c13030' }
    : { icon: '✕', title: 'Rejected', msg: `Post ${toast.postIndex} marked rejected.`, border: '#ff6b6b80', color: '#c13030' }
  )

  return (
    <div>
      {toastCopy && (
        <div className="fixed left-1/2 -translate-x-1/2 bottom-6 z-50 rounded-2xl px-4 py-3 shadow-lg flex items-start gap-3 max-w-[90vw]"
          style={{ backgroundColor: '#fff', border: `2px solid ${toastCopy.border}`, minWidth: 280 }}>
          <div className="text-lg font-bold" style={{ color: toastCopy.color }}>{toastCopy.icon}</div>
          <div>
            <p className="text-sm font-semibold" style={{ color: toastCopy.color }}>{toastCopy.title}</p>
            <p className="text-xs" style={{ color: '#555' }}>{toastCopy.msg}</p>
          </div>
        </div>
      )}
      <div className="mb-4 rounded-2xl p-3 text-xs" style={{ backgroundColor: `${PINK}10`, border: `1px solid ${PINK}40`, color: PINK }}>
        👁 Admin view — actions here write directly to the post&apos;s status, independent of the client approval math.
      </div>
      <div className="space-y-6">
        {sorted.map((post, i) => {
          const platforms = (() => { try { return JSON.parse(post.platform || '[]') as string[] } catch { return [] } })()
          const isApproved = post.status === 'approved'
          const isChanges = post.status === 'changes_requested'
          const isRejected = post.status === 'rejected'
          const borderColor = isApproved ? `${PINK}40` : (isChanges || isRejected) ? '#ff6b6b40' : 'rgba(0,0,0,0.1)'
          const busy = submitting[post.id]
          const fb = feedback[post.id] ?? ''
          return (
            <div key={post.id} className="rounded-3xl overflow-hidden" style={{ border: `1px solid ${borderColor}` }}>
              <p className="text-xs px-5 pt-4 uppercase tracking-widest" style={{ color: '#888' }}>Post {i + 1} · {post.campaign_title}</p>
              <div style={{ backgroundColor: '#f8f8f8' }}>
                <MediaCarousel assets={post.assets.map(a => ({ ...a, file_type: (a.file_type === 'video' ? 'video' : 'image') as 'image' | 'video' }))} mediaBg="#f8f8f8" />
              </div>
              <div className="p-5 space-y-3">
                {platforms.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {platforms.map((p: string) => (
                      <span key={p} className="text-[10px] font-semibold px-2 py-0.5 rounded-full uppercase tracking-wide"
                        style={{ backgroundColor: p === 'Instagram' ? `${PINK}15` : 'rgba(0,0,0,0.05)', color: p === 'Instagram' ? PINK : '#666', border: `1px solid ${p === 'Instagram' ? `${PINK}40` : 'rgba(0,0,0,0.1)'}` }}>
                        {p === 'Instagram' ? 'IG' : p === 'TikTok' ? 'TT' : p}
                      </span>
                    ))}
                  </div>
                )}
                {post.scheduled_date && (
                  <p className="text-xs font-medium" style={{ color: PINK }}>📅 {new Date(post.scheduled_date + 'T00:00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}{post.scheduled_time ? ` · ${post.scheduled_time}` : ''}</p>
                )}
                {post.caption && (
                  <p className="text-sm leading-relaxed whitespace-pre-wrap">{post.caption}</p>
                )}
                <div className="text-xs rounded-xl px-3 py-2" style={{ backgroundColor: 'rgba(0,0,0,0.04)', color: '#666' }}>
                  Post status: <strong style={{ color: '#000' }}>{post.status || 'pending'}</strong>
                </div>
                <textarea value={fb}
                  onChange={e => setFeedback(f => ({ ...f, [post.id]: e.target.value }))}
                  placeholder="Note for the designer (required for changes or rejection)"
                  rows={2}
                  className="w-full rounded-xl px-4 py-2.5 text-sm focus:outline-none"
                  style={{ backgroundColor: 'rgba(0,0,0,0.03)', border: '1px solid rgba(0,0,0,0.1)' }} />
                <div className="flex gap-2 flex-wrap">
                  <button onClick={() => act(post.id, 'approved')} disabled={busy}
                    className="px-4 py-2 rounded-full text-sm font-semibold text-black transition-opacity"
                    style={{ backgroundColor: PINK }}>Approve (override)</button>
                  <button onClick={() => act(post.id, 'changes_requested')} disabled={busy}
                    className="px-4 py-2 rounded-full text-sm font-medium"
                    style={{ border: '1px solid #ff6b6b40', color: '#ff6b6b' }}>Request changes</button>
                  <button onClick={() => act(post.id, 'rejected')} disabled={busy}
                    className="px-4 py-2 rounded-full text-sm font-medium"
                    style={{ border: '1px solid #ff6b6b40', color: '#ff6b6b' }}>Reject</button>
                  {post.status && (
                    <button onClick={() => act(post.id, null)} disabled={busy}
                      className="text-xs px-3 py-2 rounded-full" style={{ border: '1px solid rgba(0,0,0,0.1)', color: '#888' }}>Reset to pending</button>
                  )}
                </div>
                <p className="text-[11px]" style={{ color: '#888' }}>
                  Your action writes straight to the post&apos;s status, independent of the client approval math.
                </p>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
