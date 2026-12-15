import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

// GET /api/pipeline-feed?slug=empire
//
// Auth: must be a signed-in admin OR a listed pipeline_viewer for the given slug.
// Returns approved posts (with assets) from campaigns whose title matches the pipeline
// — mirroring how the admin page merges Empire campaigns into the pipeline calendar.
// Service role is only used AFTER the caller's email is verified.

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url)
  const slug = (searchParams.get('slug') || '').trim().toLowerCase()
  if (!slug) return NextResponse.json({ error: 'slug required' }, { status: 400 })

  // Who is the caller? Read their session from cookies.
  const cookieStore = await cookies()
  const authed = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll() { return cookieStore.getAll() }, setAll() {} } }
  )
  const { data: { user } } = await authed.auth.getUser()
  if (!user?.email) return NextResponse.json({ error: 'not signed in' }, { status: 401 })
  const email = user.email.toLowerCase()
  const isAdmin = (user.app_metadata as { is_admin?: boolean } | undefined)?.is_admin === true

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!serviceKey) return NextResponse.json({ error: 'server misconfigured' }, { status: 500 })
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey)

  const { data: pipeline, error: pErr } = await sb
    .from('pipelines').select('id, slug, title').eq('slug', slug).single()
  if (pErr || !pipeline) return NextResponse.json({ error: 'pipeline not found' }, { status: 404 })

  if (!isAdmin) {
    const { data: viewer } = await sb
      .from('pipeline_viewers').select('id')
      .eq('pipeline_id', pipeline.id).ilike('email', email).maybeSingle()
    if (!viewer) return NextResponse.json({ error: 'not a viewer' }, { status: 403 })
  }

  // Pipeline → campaign mapping. Keep it explicit so we never pick up the wrong
  // internal/HQ client campaign by accident.
  const PIPELINE_CLIENT_NAME: Record<string, string> = {
    empire: 'Empire Of The Sun',
  }
  const clientName = PIPELINE_CLIENT_NAME[slug]
  if (!clientName) return NextResponse.json({ posts: [] })

  const { data: camps } = await sb
    .from('campaigns')
    .select('id, title, client_name')
    .is('deleted_at', null)
    .eq('client_name', clientName)
  if (!camps?.length) return NextResponse.json({ posts: [] })

  const { data: posts } = await sb
    .from('posts')
    .select('id, caption, scheduled_date, scheduled_time, status, platform, campaign_id, post_assets(id, file_url, thumbnail_url, file_type, position)')
    .in('campaign_id', camps.map(c => c.id))
    .is('deleted_at', null)
    .eq('status', 'approved')

  const titleMap = new Map(camps.map(c => [c.id, { title: c.title, client_name: c.client_name }]))
  const result = (posts || []).map(p => {
    const assets = (p.post_assets || []).sort((a: { position: number }, b: { position: number }) => a.position - b.position)
    return {
      id: p.id,
      caption: p.caption,
      scheduled_date: p.scheduled_date,
      scheduled_time: p.scheduled_time,
      status: p.status,
      platform: p.platform,
      campaign_id: p.campaign_id,
      campaign_title: titleMap.get(p.campaign_id)?.title || 'Campaign',
      assets: assets.map((a: { id: string; file_url: string; thumbnail_url: string | null; file_type: string }) => ({
        id: a.id, file_url: a.file_url, thumbnail_url: a.thumbnail_url, file_type: a.file_type,
      })),
    }
  })

  return NextResponse.json({ posts: result })
}
