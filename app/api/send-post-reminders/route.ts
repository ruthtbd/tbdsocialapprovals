import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { Resend } from 'resend'

// Called daily by Vercel Cron (Hobby plan — once a day is all we get).
// Builds a single "today's posts" digest email for Ruth covering every approved post
// scheduled to go out that day, then marks reminder_sent_at so manual re-runs don't dupe.
//
// Schedule:        0 21 * * *   (21:00 UTC ≈ 8am AEDT / 7am AEST) — see vercel.json
// Auth:            requires header `Authorization: Bearer ${CRON_SECRET}` — Vercel Cron adds
//                  this automatically when CRON_SECRET is set.
// Env required:    SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY, NOTIFICATION_EMAIL, CRON_SECRET

export const dynamic = 'force-dynamic'

const TZ = 'Australia/Sydney'
const FROM_EMAIL = process.env.RESEND_FROM_EMAIL || 'The Break Digital <no-reply@thebreakdigital.com>'

function sydneyToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now).reduce<Record<string, string>>((acc, p) => { acc[p.type] = p.value; return acc }, {})
  return `${parts.year}-${parts.month}-${parts.day}`
}
function escapeHtml(s: string) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') }
function prettyDate(iso: string) {
  return new Date(iso + 'T00:00:00').toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ })
}

export async function GET(req: Request) {
  const expected = process.env.CRON_SECRET
  if (expected) {
    const auth = req.headers.get('authorization')
    if (auth !== `Bearer ${expected}`) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  const RESEND_API_KEY = process.env.RESEND_API_KEY
  const NOTIFICATION_EMAIL = process.env.NOTIFICATION_EMAIL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!RESEND_API_KEY || !NOTIFICATION_EMAIL || !serviceKey) {
    return NextResponse.json({ skipped: true, reason: 'env not fully configured' })
  }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey)
  const resend = new Resend(RESEND_API_KEY)

  const today = sydneyToday()

  const { data: posts, error } = await sb.from('posts')
    .select('id, caption, scheduled_date, scheduled_time, platform, campaign_id, post_assets(id, file_url, thumbnail_url, file_type, position), campaigns(title, client_name)')
    .eq('status', 'approved')
    .eq('scheduled_date', today)
    .is('reminder_sent_at', null)
    .is('deleted_at', null)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  if (!posts || posts.length === 0) {
    return NextResponse.json({ ok: true, date: today, sent: 0, reason: 'nothing scheduled today' })
  }

  // Sort by scheduled_time (nulls last)
  posts.sort((a, b) => {
    const at = a.scheduled_time as string | null, bt = b.scheduled_time as string | null
    if (!at && !bt) return 0
    if (!at) return 1
    if (!bt) return -1
    return at.localeCompare(bt)
  })

  type Asset = { id: string; file_url: string; thumbnail_url: string | null; file_type: string; position: number }
  const postBlocks = posts.map(p => {
    const campaign = Array.isArray(p.campaigns) ? p.campaigns[0] : p.campaigns
    const assets = ((p.post_assets || []) as Asset[]).sort((a, b) => a.position - b.position)
    let platforms: string[] = []
    try { platforms = JSON.parse(p.platform || '[]') } catch {}
    const caption = (p.caption || '').trim()
    const captionHtml = caption ? escapeHtml(caption).replace(/\n/g, '<br/>') : '<em style="color:#888">No caption</em>'
    const timeLabel = p.scheduled_time ? escapeHtml(p.scheduled_time as string) : 'Time TBC'

    const assetBlocks = assets.map((a, i) => {
      const isVideo = a.file_type === 'video'
      const preview = isVideo ? (a.thumbnail_url || '') : a.file_url
      const label = isVideo ? '🎬 Video' : `🖼 Image`
      return `<div style="margin:0 0 12px">
        ${preview ? `<img src="${preview}" alt="" style="width:100%;border-radius:8px;display:block" />` : ''}
        <p style="margin:6px 0 0;font-size:12px;color:#555">
          <strong>${label} ${i + 1} of ${assets.length}</strong> ·
          <a href="${a.file_url}" download style="color:#f6a7d7;font-weight:600;text-decoration:none">⬇ Download${isVideo ? ' video' : ''}</a>
        </p>
      </div>`
    }).join('')

    return `<div style="border:1px solid #eee;border-radius:12px;padding:16px;margin:0 0 16px">
      <p style="color:#f6a7d7;font-weight:600;margin:0 0 4px">⏰ ${timeLabel}</p>
      <h3 style="margin:0 0 4px;font-size:16px">${escapeHtml(campaign?.title || 'Post')}</h3>
      <p style="color:#888;margin:0 0 12px;font-size:12px">${escapeHtml(campaign?.client_name || '')}${platforms.length ? ' · ' + platforms.map(escapeHtml).join(', ') : ''}</p>
      ${assetBlocks}
      <div style="background:#fafafa;border-radius:8px;padding:12px;font-size:13px;line-height:1.5">${captionHtml}</div>
    </div>`
  }).join('')

  const subject = `☀️ ${posts.length} post${posts.length === 1 ? '' : 's'} going out today — ${prettyDate(today)}`
  const html = `<!doctype html><html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#fff;color:#111;max-width:640px;margin:24px auto;padding:0 20px">
    <h2 style="margin:0 0 4px">Good morning ☀️</h2>
    <p style="color:#666;margin:0 0 20px">${posts.length} approved post${posts.length === 1 ? '' : 's'} scheduled for ${escapeHtml(prettyDate(today))}.</p>
    ${postBlocks}
    <p style="color:#888;font-size:12px;margin-top:24px">Daily digest from The Break Digital. Approved posts without times appear at the bottom.</p>
  </body></html>`

  try {
    await resend.emails.send({ from: FROM_EMAIL, to: NOTIFICATION_EMAIL, subject, html })
    await sb.from('posts').update({ reminder_sent_at: new Date().toISOString() }).in('id', posts.map(p => p.id))
    return NextResponse.json({ ok: true, date: today, sent: posts.length, ids: posts.map(p => p.id) })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
