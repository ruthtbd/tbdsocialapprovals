'use client'

// Per-reviewer, per-campaign approval. Requires a logged-in Supabase Auth session
// whose email matches a reviewers row for this campaign. Each reviewer's approval is
// tracked separately in post_reviews; the post's own `status` is updated to the
// aggregate ("approved" only when every assigned reviewer has approved; "changes_requested"
// or "rejected" as soon as any reviewer sets that).

import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { supabase, parsePlatforms, fetchPostsWithAssets, type Campaign, type PostWithAssets, type PostStatus } from '@/lib/supabase'
import { MediaCarousel } from '@/components/MediaCarousel'

const PINK = '#f6a7d7'

type PostUI = PostWithAssets & { myStatus: PostStatus | null; myFeedback: string | null; feedbackDraft: string; submitting: boolean }

function formatDate(d: string | null) {
  if (!d) return null
  return new Date(d + 'T00:00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })
}

function PlatformChip({ name }: { name: string }) {
  const IG = '#e0308c'
  const style = name === 'Instagram'
    ? { backgroundColor: `${IG}15`, color: IG, border: `1px solid ${IG}40` }
    : name === 'TikTok'
      ? { backgroundColor: '#00000010', color: '#000', border: '1px solid rgba(0,0,0,0.3)' }
      : { backgroundColor: 'rgba(0,0,0,0.05)', color: '#666', border: '1px solid rgba(0,0,0,0.1)' }
  return (
    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full uppercase tracking-wide" style={style}>
      {name === 'Instagram' ? 'IG' : name === 'TikTok' ? 'TT' : name}
    </span>
  )
}

export default function ReviewerCampaignPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const [campaign, setCampaign] = useState<Campaign | null>(null)
  const [posts, setPosts] = useState<PostUI[]>([])
  const [reviewerId, setReviewerId] = useState<string | null>(null)
  const [userEmail, setUserEmail] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [isAdmin, setIsAdmin] = useState(false)
  const [isViewer, setIsViewer] = useState(false)
  const [tab, setTab] = useState<'review' | 'grid'>('review')
  const [toast, setToast] = useState<{ kind: 'approved' | 'changes_requested' | 'rejected'; postIndex: number } | null>(null)

  useEffect(() => {
    if (!id) return
    (async () => {
      const { data: s } = await supabase.auth.getSession()
      if (!s.session?.user?.email) { router.replace('/review'); return }
      const myEmail = s.session.user.email.toLowerCase()
      setUserEmail(myEmail)
      const admin = (s.session.user.app_metadata as { is_admin?: boolean } | undefined)?.is_admin === true
      setIsAdmin(admin)

      // Admins can view any campaign's reviewer page without being a listed reviewer.
      // Everyone else must be either an approver or a viewer on this campaign.
      const { data: revs } = await supabase.from('reviewers').select('id, role').eq('campaign_id', id).ilike('email', myEmail).maybeSingle()
      if (!revs && !admin) { setError('You are not assigned to this campaign. Ask the admin to add you.'); setLoading(false); return }
      setReviewerId(revs?.id ?? null)
      setIsViewer(revs?.role === 'viewer')

      const { data: c } = await supabase.from('campaigns').select('*').eq('id', id).single()
      if (!c) { setError('Campaign not found.'); setLoading(false); return }
      setCampaign(c)

      const all = await fetchPostsWithAssets(id)
      // Match admin sort: by scheduled_date asc, undated at the end. Reviewers expect to see
      // posts in the order they'll actually go out, not in the order they were added.
      all.sort((a, b) => {
        if (!a.scheduled_date && !b.scheduled_date) return 0
        if (!a.scheduled_date) return 1
        if (!b.scheduled_date) return -1
        return new Date(a.scheduled_date).getTime() - new Date(b.scheduled_date).getTime()
      })
      // Admins have no reviewer row — they preview without a "myStatus" per post.
      const myReviews = revs ? (await supabase.from('post_reviews').select('post_id, status, feedback').eq('reviewer_id', revs.id)).data : []
      const map = new Map((myReviews || []).map(r => [r.post_id as string, r]))
      setPosts(all.map(p => {
        const r = map.get(p.id) as { status: PostStatus | null; feedback: string | null } | undefined
        return { ...p, myStatus: r?.status ?? null, myFeedback: r?.feedback ?? null, feedbackDraft: r?.feedback ?? '', submitting: false }
      }))
      setLoading(false)
    })()
  }, [id, router])

  async function setMyStatus(postId: string, status: PostStatus | null, feedback: string) {
    if (!campaign) return
    setPosts(p => p.map(x => x.id === postId ? { ...x, submitting: true } : x))

    if (isAdmin) {
      // Admin override — writes directly to posts.status, bypassing the reviewer aggregate.
      // Admins have full UPDATE rights via RLS; no post_reviews row is inserted, so their
      // action doesn't change the "approved by all clients" math.
      await supabase.from('posts').update({ status, feedback: feedback || null }).eq('id', postId)
    } else if (reviewerId) {
      // Regular reviewer — upsert their row; the DB trigger recomputes posts.status.
      await supabase.from('post_reviews').upsert({
        post_id: postId, reviewer_id: reviewerId, status, feedback: feedback || null, updated_at: new Date().toISOString(),
      }, { onConflict: 'post_id,reviewer_id' })
    } else {
      setPosts(p => p.map(x => x.id === postId ? { ...x, submitting: false } : x))
      return
    }

    // Fire email notification (and log the response so we can debug delivery problems)
    if (status) {
      fetch('/api/notify-approval', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postId, status, reviewerName: userEmail, feedback: feedback || null }),
      }).then(async r => {
        const body = await r.json().catch(() => ({}))
        if (!r.ok || body.error) console.warn('notify-approval:', r.status, body)
        else console.log('notify-approval:', body)
      }).catch(e => console.warn('notify-approval fetch failed:', e))
    }

    setPosts(p => p.map(x => x.id === postId ? {
      ...x,
      myStatus: isAdmin ? null : status,
      myFeedback: isAdmin ? null : (feedback || null),
      status: isAdmin ? status : x.status,
      feedback: isAdmin ? (feedback || null) : x.feedback,
      submitting: false,
    } : x))
    if (status) {
      const idx = posts.findIndex(p => p.id === postId)
      setToast({ kind: status as 'approved' | 'changes_requested' | 'rejected', postIndex: idx >= 0 ? idx + 1 : 0 })
      setTimeout(() => setToast(null), 3500)
    }
  }

  if (loading) return <div className="min-h-screen p-10 text-sm" style={{ color: '#888' }}>Loading…</div>
  if (error) return <div className="min-h-screen p-10" style={{ color: '#000' }}>
    <Link href="/review" className="text-sm" style={{ color: PINK }}>← Back</Link>
    <p className="mt-6 text-sm">{error}</p>
  </div>
  if (!campaign) return null

  const outstanding = posts.filter(p => p.myStatus === null || p.myStatus === 'changes_requested' || p.myStatus === 'rejected').length

  const toastCopy = toast && (
    toast.kind === 'approved' ? { icon: '✓', title: 'Approved', msg: `Post ${toast.postIndex} marked approved — the team has been notified.`, border: `${PINK}80`, color: PINK }
    : toast.kind === 'changes_requested' ? { icon: '⚡', title: 'Changes requested', msg: `Post ${toast.postIndex} — your feedback was sent.`, border: '#ff6b6b80', color: '#c13030' }
    : { icon: '✕', title: 'Rejected', msg: `Post ${toast.postIndex} marked rejected — the team has been notified.`, border: '#ff6b6b80', color: '#c13030' }
  )

  return (
    <div className="min-h-screen" style={{ backgroundColor: '#fff', color: '#000' }}>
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
      <div className="max-w-xl mx-auto p-6 md:p-10">
        <div className="flex items-center justify-between mb-2">
          <Link href="/review" className="text-sm" style={{ color: '#888' }}>← All campaigns</Link>
          <span className="text-xs" style={{ color: '#888' }}>Signed in as {userEmail}</span>
        </div>
        <h1 className="text-2xl font-bold mb-1" style={{ color: PINK }}>{campaign.title}</h1>
        {campaign.client_name && <p className="text-sm mb-4" style={{ color: '#666' }}>{campaign.client_name}</p>}

        {/* Tab switcher: Review | Feed grid */}
        <div className="flex gap-1 mb-5 border-b" style={{ borderColor: 'rgba(0,0,0,0.08)' }}>
          {([
            { id: 'review' as const, label: '📝 Review' },
            { id: 'grid' as const, label: '▦ Feed grid' },
          ]).map(t => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className="px-4 py-2 text-sm font-medium -mb-px border-b-2"
              style={tab === t.id
                ? { borderColor: PINK, color: '#000' }
                : { borderColor: 'transparent', color: '#888' }}>
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'grid' ? (
          <FeedGridView posts={posts} />
        ) : (
          <>
        {isAdmin ? (
          <div className="mb-6 rounded-2xl p-4 text-sm" style={{ backgroundColor: `${PINK}10`, border: `1px solid ${PINK}40`, color: PINK }}>
            👁 Admin view — any action you take here directly overrides the post&apos;s status. The client approval math is left alone.
          </div>
        ) : isViewer ? (
          <div className="mb-6 rounded-2xl p-4 text-sm" style={{ backgroundColor: 'rgba(0,0,0,0.04)', border: '1px solid rgba(0,0,0,0.1)', color: '#666' }}>
            👁 You&apos;re here as a viewer. You can see everything but can&apos;t vote — approvals are handled by the assigned approvers on this campaign.
          </div>
        ) : (
          <div className="mb-6 rounded-2xl p-4 text-sm" style={{ backgroundColor: `${PINK}10`, border: `1px solid ${PINK}40` }}>
            <strong>{outstanding}</strong> of {posts.length} posts still need your review.
          </div>
        )}

        <div className="space-y-6">
          {posts.map((post, i) => {
            const isApproved = post.myStatus === 'approved'
            const isChanges = post.myStatus === 'changes_requested'
            const isRejected = post.myStatus === 'rejected'
            const platforms = parsePlatforms(post.platform)
            return (
              <div key={post.id} className="rounded-3xl overflow-hidden" style={{ border: `1px solid ${isApproved ? `${PINK}40` : (isChanges || isRejected) ? '#ff6b6b40' : 'rgba(0,0,0,0.1)'}` }}>
                <p className="text-xs px-5 pt-4 uppercase tracking-widest" style={{ color: '#888' }}>Post {i + 1}</p>
                <div style={{ backgroundColor: '#f8f8f8' }}>
                  <MediaCarousel assets={post.assets} mediaBg="#f8f8f8" />
                </div>
                <div className="p-5 space-y-3">
                  {platforms.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">{platforms.map(p => <PlatformChip key={p} name={p} />)}</div>
                  )}
                  {post.scheduled_date && (
                    <p className="text-xs font-medium" style={{ color: PINK }}>📅 {formatDate(post.scheduled_date)}</p>
                  )}
                  {post.caption && (
                    <p className="text-sm leading-relaxed whitespace-pre-wrap">{post.caption}</p>
                  )}

                  {isViewer ? (
                    <div className="text-xs rounded-xl px-3 py-2" style={{ backgroundColor: 'rgba(0,0,0,0.04)', color: '#666' }}>
                      Post status: <strong style={{ color: '#000' }}>{post.status || 'pending'}</strong>
                    </div>
                  ) : isAdmin ? (
                    <>
                      <div className="text-xs rounded-xl px-3 py-2" style={{ backgroundColor: 'rgba(0,0,0,0.04)', color: '#666' }}>
                        Post status: <strong style={{ color: '#000' }}>{post.status || 'pending'}</strong>
                      </div>
                      <textarea value={post.feedbackDraft}
                        onChange={e => setPosts(p => p.map(x => x.id === post.id ? { ...x, feedbackDraft: e.target.value } : x))}
                        placeholder="Note for the designer (required for changes or rejection)"
                        rows={2}
                        className="w-full rounded-xl px-4 py-2.5 text-sm focus:outline-none"
                        style={{ backgroundColor: 'rgba(0,0,0,0.03)', border: '1px solid rgba(0,0,0,0.1)' }} />
                      <div className="flex gap-2 flex-wrap">
                        <button onClick={() => setMyStatus(post.id, 'approved', '')} disabled={post.submitting}
                          className="px-4 py-2 rounded-full text-sm font-semibold text-black transition-opacity"
                          style={{ backgroundColor: PINK }}>Approve (override)</button>
                        <button onClick={() => {
                          if (!post.feedbackDraft.trim()) { alert('Please write a note explaining the change.'); return }
                          setMyStatus(post.id, 'changes_requested', post.feedbackDraft)
                        }} disabled={post.submitting}
                          className="px-4 py-2 rounded-full text-sm font-medium"
                          style={{ border: '1px solid #ff6b6b40', color: '#ff6b6b' }}>Request changes</button>
                        <button onClick={() => {
                          if (!post.feedbackDraft.trim()) { alert('Please write a note explaining the rejection.'); return }
                          setMyStatus(post.id, 'rejected', post.feedbackDraft)
                        }} disabled={post.submitting}
                          className="px-4 py-2 rounded-full text-sm font-medium"
                          style={{ border: '1px solid #ff6b6b40', color: '#ff6b6b' }}>Reject</button>
                        {post.status && (
                          <button onClick={() => setMyStatus(post.id, null, '')} disabled={post.submitting}
                            className="text-xs px-3 py-2 rounded-full" style={{ border: '1px solid rgba(0,0,0,0.1)', color: '#888' }}>Reset to pending</button>
                        )}
                      </div>
                      <p className="text-[11px]" style={{ color: '#888' }}>
                        Your action writes straight to the post&apos;s status, independent of the client approval math.
                      </p>
                    </>
                  ) : isApproved ? (
                    <div className="flex items-center justify-between gap-3">
                      <div className="text-sm font-medium py-2 px-4 rounded-full" style={{ backgroundColor: `${PINK}20`, color: PINK }}>✓ You approved</div>
                      <button onClick={() => setMyStatus(post.id, null, '')} disabled={post.submitting}
                        className="text-xs px-3 py-1.5 rounded-full" style={{ border: '1px solid rgba(0,0,0,0.1)', color: '#888' }}>Undo</button>
                    </div>
                  ) : (
                    <>
                      <textarea value={post.feedbackDraft}
                        onChange={e => setPosts(p => p.map(x => x.id === post.id ? { ...x, feedbackDraft: e.target.value } : x))}
                        placeholder="Add a note (required for changes or rejection)"
                        rows={2}
                        className="w-full rounded-xl px-4 py-2.5 text-sm focus:outline-none"
                        style={{ backgroundColor: 'rgba(0,0,0,0.03)', border: '1px solid rgba(0,0,0,0.1)' }} />
                      <div className="flex gap-2 flex-wrap">
                        <button onClick={() => setMyStatus(post.id, 'approved', '')} disabled={post.submitting}
                          className="px-4 py-2 rounded-full text-sm font-semibold text-black transition-opacity"
                          style={{ backgroundColor: PINK }}>Approve</button>
                        <button onClick={() => {
                          if (!post.feedbackDraft.trim()) { alert('Please write a note so we know what to change.'); return }
                          setMyStatus(post.id, 'changes_requested', post.feedbackDraft)
                        }} disabled={post.submitting}
                          className="px-4 py-2 rounded-full text-sm font-medium"
                          style={{ border: '1px solid #ff6b6b40', color: '#ff6b6b' }}>Request changes</button>
                        <button onClick={() => {
                          if (!post.feedbackDraft.trim()) { alert('Please write a note explaining the rejection.'); return }
                          setMyStatus(post.id, 'rejected', post.feedbackDraft)
                        }} disabled={post.submitting}
                          className="px-4 py-2 rounded-full text-sm font-medium"
                          style={{ border: '1px solid #ff6b6b40', color: '#ff6b6b' }}>Reject</button>
                      </div>
                      {(isChanges || isRejected) && post.myFeedback && (
                        <p className="text-xs" style={{ color: '#ff6b6b' }}>Your note: &quot;{post.myFeedback}&quot;</p>
                      )}
                    </>
                  )}
                </div>
              </div>
            )
          })}
        </div>
          </>
        )}
      </div>
    </div>
  )
}

// IG-style 3-wide grid preview using the first asset of each post as the tile.
// Sorted by scheduled_date descending (newest first) with undated at the end,
// mirroring how the client's IG feed will actually read.
function FeedGridView({ posts }: { posts: PostUI[] }) {
  const sorted = [...posts].sort((a, b) => {
    if (a.scheduled_date && b.scheduled_date) return b.scheduled_date.localeCompare(a.scheduled_date)
    if (a.scheduled_date) return -1
    if (b.scheduled_date) return 1
    return 0
  })
  if (sorted.length === 0) return <p className="text-sm py-10 text-center" style={{ color: '#888' }}>No posts yet.</p>
  return (
    <div>
      <p className="text-xs mb-3" style={{ color: '#888' }}>
        How the feed will look, newest first.
      </p>
      <div className="grid grid-cols-3 gap-0.5">
        {sorted.map(post => {
          const cover = post.assets[0]
          const isVideo = cover?.file_type === 'video'
          const thumb = isVideo ? (cover as PostUI['assets'][number]).thumbnail_url : cover?.file_url
          const statusColor =
            post.status === 'approved'          ? '#10b981' :
            post.status === 'changes_requested' ? '#ff6b6b' :
            post.status === 'rejected'          ? '#ff6b6b' :
                                                   'rgba(255,255,255,0.75)'
          return (
            <div key={post.id} className="aspect-square relative overflow-hidden"
              style={{ backgroundColor: '#f2f2f2' }}>
              {thumb ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={thumb} alt="" className="absolute inset-0 w-full h-full object-cover" />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center text-[10px]" style={{ color: '#aaa' }}>No image</div>
              )}
              {post.assets.length > 1 && (
                <div className="absolute top-1.5 right-1.5 text-white text-[10px] font-semibold">⧉</div>
              )}
              {isVideo && (
                <div className="absolute top-1.5 right-1.5 text-white text-[12px]">▶</div>
              )}
              <div className="absolute bottom-1 left-1 right-1 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: statusColor }} />
                {post.scheduled_date && (
                  <span className="text-[9px] font-semibold px-1 py-0.5 rounded"
                    style={{ color: '#000', backgroundColor: 'rgba(255,255,255,0.9)' }}>
                    {new Date(post.scheduled_date + 'T00:00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}
                  </span>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
