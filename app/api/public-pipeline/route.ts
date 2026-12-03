import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

// Read-only public fetch for a pipeline + its items, keyed by slug + share_token.
// Uses the service role so the client can see rows without a Supabase session,
// but only returns data if the token matches — so share_token acts as the auth.
//
// GET /api/public-pipeline?slug=empire&token=<share_token>

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url)
  const slug = (searchParams.get('slug') || '').trim().toLowerCase()
  const token = (searchParams.get('token') || '').trim()
  if (!slug || !token) return NextResponse.json({ error: 'slug and token required' }, { status: 400 })

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!serviceKey) return NextResponse.json({ error: 'server misconfigured — SUPABASE_SERVICE_ROLE_KEY not set' }, { status: 500 })

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey)

  const { data: pipeline, error: pErr } = await supabase
    .from('pipelines')
    .select('id, slug, title, client_name, accent, share_token')
    .eq('slug', slug)
    .single()

  if (pErr || !pipeline) return NextResponse.json({ error: 'not found' }, { status: 404 })
  if (pipeline.share_token !== token) return NextResponse.json({ error: 'invalid token' }, { status: 403 })

  const [{ data: items }, { data: references }] = await Promise.all([
    supabase
      .from('pipeline_items')
      .select('id, title, status, post_date, build_deadline, platform, owner, notes')
      .eq('pipeline_id', pipeline.id)
      .order('post_date', { ascending: true, nullsFirst: false }),
    supabase
      .from('pipeline_references')
      .select('id, label, url, category, notes, position')
      .eq('pipeline_id', pipeline.id)
      .order('position', { ascending: true }),
  ])

  return NextResponse.json({
    pipeline: { slug: pipeline.slug, title: pipeline.title, client_name: pipeline.client_name, accent: pipeline.accent },
    items: items || [],
    references: references || [],
  })
}
