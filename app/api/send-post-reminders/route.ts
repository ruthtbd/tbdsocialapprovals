import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { Resend } from 'resend'

// Called by Vercel Cron every 15 minutes.
// Finds posts whose scheduled date/time (Sydney local) has arrived and that haven't had a
// reminder email sent yet, then emails Ruth a reminder-with-content for each one.
//
// Schedule:        */15 * * * *  (see vercel.json)
// Auth:            requires header `Authorization: Bearer ${CRON_SECRET}` — Vercel Cron sends
//                  this automatically when CRON_SECRET is set.
// Env required:    SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY, NOTIFICATION_EMAIL, CRON_SECRET

export const dynamic = 'force-dynamic'

const TZ = 'Australia/Sydney'
const FROM_EMAIL = process.env.RESEND_FROM_EMAIL || 'The Break Digital <no-reply@thebreakdigital.com>'

function sydneyParts(now = new Date()) {
  // Returns { date: 'YYYY-MM-DD', time: 'HH:MM' } in Sydney local time.
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(now).reduce<Record<string, string>>((acc, p) => { acc[p.type] = p.value; return acc }, {})
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` }
}

function escapeHtml(s: string) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') }

export async function GET(req: Request) {
  // Vercel Cron attaches Authorization: Bearer ${CRON_SECRET}.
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

  const { date: today, time: nowTime } = sydneyParts()

  // Candidate posts: approved, going out today, reminder not yet sent, with a time set.
  const { data: candidates, error } = await sb.from('posts')
    .select('id, caption, scheduled_date, scheduled_time, platform, campaign_id, post_assets(id, file_url, thumbnail_url, file_type, position), campaigns(title, client_name)')
    .eq('status', 'approved')
    .eq('scheduled_date', today)
    .not('scheduled_time', 'is', null)
    .is('reminder_sent_at', null)
    .is('deleted_at', null)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const due = (candidates || []).filter(p => (p.scheduled_time as string) <= nowTime)
  if (due.length === 0) return NextResponse.json({ ok: true, now: `${today} ${nowTime}`, due: 0 })

  const sent: string[] = []
  const failed: { id: string; error: string }[] = []

  for (const p of due) {
    const campaign = Array.isArray(p.campaigns) ? p.campaigns[0] : p.campaigns
    const assets = (p.post_assets || []).sort((a: { position: number }, b: { position: number }) => a.position - b.position)
    const firstAsset = assets[0] as { file_url: string; thumbnail_url: string | null; file_type: string } | undefined
    const previewUrl = firstAsset?.file_type === 'video' ? firstAsset.thumbnail_url : firstAsset?.file_url

    let platforms: string[] = []
    try { platforms = JSON.parse(p.platform || '[]') } catch { /* ignore */ }

    const caption = (p.caption || '').trim()
    const captionHtml = caption ? escapeHtml(caption).replace(/\n/g, '<br/>') : '<em style="color:#888">No caption</em>'
    const subject = `⏰ Going out now — ${campaign?.title || 'post'} · ${p.scheduled_time}`
    const html = `<!doctype html><html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#fff;color:#111;max-width:560px;margin:24px auto;padding:0 20px">
      <p style="color:#f6a7d7;font-weight:600;margin:0 0 4px">⏰ Scheduled to go out · ${escapeHtml(p.scheduled_time as string)}</p>
      <h2 style="margin:0 0 8px">${escapeHtml(campaign?.title || 'Post')}</h2>
      <p style="color:#666;margin:0 0 16px">${escapeHtml(campaign?.client_name || '')}${platforms.length ? ' · ' + platforms.map(escapeHtml).join(', ') : ''}</p>
      ${previewUrl ? `<img src="${previewUrl}" alt="" style="width:100%;border-radius:12px;display:block;margin:0 0 16px" />` : ''}
      <div style="background:#f8f8f8;border-radius:12px;padding:16px;font-size:14px;line-height:1.5">${captionHtml}</div>
      <p style="color:#888;font-size:12px;margin-top:16px">This reminder was sent automatically at the scheduled post time.</p>
    </body></html>`

    try {
      await resend.emails.send({ from: FROM_EMAIL, to: NOTIFICATION_EMAIL, subject, html })
      await sb.from('posts').update({ reminder_sent_at: new Date().toISOString() }).eq('id', p.id)
      sent.push(p.id)
    } catch (e) {
      failed.push({ id: p.id, error: (e as Error).message })
    }
  }

  return NextResponse.json({ ok: true, now: `${today} ${nowTime}`, sent: sent.length, failed, sentIds: sent })
}
