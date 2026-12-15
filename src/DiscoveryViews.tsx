import { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  Bookmark,
  Cloud,
  Globe2,
  RotateCw,
  Search,
  SearchX,
  TriangleAlert,
} from 'lucide-react'
import { back, get, notify, set, useApp } from './store'
import { Icon, Loader } from './widgets'
import { Collection } from './Library'
import { load, pageSize, type Item, type View } from './model'
import { CatalogRow, Retry, WishRow } from './CatalogRows'
import {
  changeBook,
  checkEntries,
  discoverySession,
  fulfilled,
  mergeLocal,
  useDiscovery,
  resetDiscovery,
  type Check,
  type Discovery,
  type Entry,
  type Kind,
} from './discovery'

const titles = { song: 'Songs', album: 'Albums', artist: 'Artists' }
const kinds = Object.keys(titles) as Kind[]

type Group = { rows: Entry[]; busy: boolean; error?: string; next?: number | null }
function ResultsGroup({
  kind,
  local,
  view,
  group,
  session,
  checks,
  more,
  retry,
}: {
  kind: Kind
  local: Item[]
  view: View
  group?: Group
  session: Discovery
  checks: Record<string, Check>
  more: (offset: number) => void
  retry: (entry: Entry) => void
}) {
  const [visible, show] = useState(5)
  const entries = group?.rows || []
  const all = useMemo(
    () =>
      mergeLocal(
        local.filter((r) => r.kind === kind),
        entries.map((e) => checks[e.id]?.local),
      ),
    [local, kind, group?.rows, checks],
  )
  const rows = useMemo(() => all.slice(0, visible), [all, visible])
  const matches = new Map(entries.map((e) => [checks[e.id]?.local?.id, e]))
  const external = entries.filter((e) => !checks[e.id]?.local)
  function render(entry: Entry, matched = false) {
    return (
      <CatalogRow
        key={entry.id}
        entry={entry}
        check={checks[entry.id]}
        matched={matched}
        session={session}
        retry={() => retry(entry)}
      />
    )
  }
  const next = group?.busy || group?.error ? null : group?.next
  if (!rows.length && !external.length && !group?.busy && next == null) return null
  return (
    <section className="result-group" aria-label={titles[kind]}>
      <h2>
        {titles[kind]}
        {group?.busy && <Loader />}
      </h2>
      {!!rows.length && (
        <Collection
          view={view}
          inline
          rows={rows}
          more={false}
          fetchMore={() => {}}
          busy={false}
          grid={false}
          details={
            kind === 'song'
              ? undefined
              : (r) => {
                  const e = matches.get(r.id)
                  return e && render(e, true)
                }
          }
        />
      )}
      {all.length > visible && (
        <button className="catalog-more text-link" onClick={() => show((v) => v + 15)}>
          More from your library
        </button>
      )}
      {external.map((e) => render(e))}
      {next != null && (
        <button className="catalog-more text-link" onClick={() => more(next)}>
          More from MusicBrainz
        </button>
      )}
    </section>
  )
}

export function SearchResults({ view }: { view: View }) {
  const enabled = useDiscovery((s) => s.enabled)
  const live = useApp((s) => !!s.server)
  const [session] = useState(discoverySession)
  const [local, update] = useState<Item[]>([])
  const [busy, wait] = useState(true)
  const [error, fail] = useState('')
  const [offset, next] = useState<number | null>(0)
  const [groups, change] = useState<Partial<Record<Kind, Group>>>({})
  const [checks, mark] = useState<Record<string, Check>>({})
  const query = view.query || ''
  const discovery = enabled && query.trim().length >= 2 && /[\p{L}\p{N}]/u.test(query)
  const types = view.catalogArtist && enabled ? kinds.slice(0, 2) : kinds
  async function library(start: number) {
    wait(true)
    fail('')
    const account = get().account
    try {
      const data = await load(view, live, 'newest', start)
      if (!session.active() || account !== get().account) return
      update((old) => (start ? [...old, ...data.rows] : data.rows))
      // search3 accepts one offset per type. A mixed page can hold 3 × pageSize.
      next(data.more ? start + pageSize : null)
      set({ connected: live })
    } catch (e) {
      if (session.active() && account === get().account) {
        fail(String(e))
        set({ connected: false })
      }
    } finally {
      if (session.active()) wait(false)
    }
  }
  function verify(entries: Entry[]) {
    void checkEntries(session, entries, (entry, result) =>
      mark((old) => ({ ...old, [entry.id]: result })),
    )
  }
  async function catalog(kind: Kind, start = 0) {
    const previous = groups[kind]?.rows || []
    const publish = (g: Group) => change((old) => ({ ...old, [kind]: g }))
    publish({ rows: previous, busy: true })
    try {
      const page = await session.page({
        type: 'search',
        kind,
        query,
        artist: view.catalogArtist,
        offset: start,
      })
      if (!session.active()) return
      const seen = new Set(previous.map((e) => e.id))
      const entries = page.rows.filter((e) => {
        if (seen.has(e.id)) return false
        seen.add(e.id)
        return true
      })
      publish({ rows: [...previous, ...entries], busy: false, next: page.next })
      verify(entries)
    } catch (e) {
      if (session.active()) publish({ rows: previous, busy: false, error: String(e), next: start })
    }
  }
  useEffect(() => {
    const nav = setTimeout(() => void library(0), 230)
    const global = setTimeout(() => {
      if (discovery) for (const kind of types) void catalog(kind)
    }, 650)
    return () => {
      clearTimeout(nav)
      clearTimeout(global)
      session.cancel()
    }
  }, [])
  const empty = !local.length && !types.some((k) => groups[k]?.rows.length)
  const pending = busy || (discovery && types.some((k) => !groups[k] || groups[k]?.busy))
  // One service outage can affect all three sections. Keep successful pages intact.
  const failed = types.filter((kind) => groups[kind]?.error)
  function retryCatalog() {
    for (const kind of failed) void catalog(kind, groups[kind]?.next ?? 0)
  }
  return (
    <main className="panel library discovery">
      <div className="library-head">
        <Icon label="Go back" click={back}>
          <ArrowLeft />
        </Icon>
        <h1>{view.catalogArtist ? query : 'Search results'}</h1>
        {enabled && (
          <span className="provider" title="MusicBrainz search enabled">
            <Globe2 size={14} />
            {live ? 'MusicBrainz' : 'Preview'}
          </span>
        )}
      </div>
      {failed.length > 0 && (
        <div className="catalog-notice" role="status">
          <TriangleAlert size={18} aria-hidden="true" />
          <span>{[...new Set(failed.map((kind) => groups[kind]?.error))].join(' ')}</span>
          <button className="text-link" aria-label="Retry MusicBrainz" onClick={retryCatalog}>
            <RotateCw size={14} aria-hidden="true" />
            Retry
          </button>
        </div>
      )}
      <div className="scroll-list result-scroll">
        {discovery && (
          <div className="catalog-legend">
            <Cloud size={15} /> Missing from your library
          </div>
        )}
        {error && <Retry message={error} retry={() => void library(offset ?? 0)} />}
        {types.map((kind) => (
          <ResultsGroup
            key={kind}
            kind={kind}
            local={local}
            session={session}
            view={view}
            group={groups[kind]}
            checks={checks}
            retry={(e) => verify([e])}
            more={(n) => void catalog(kind, n)}
          />
        ))}
        {offset !== null && offset > 0 && !error && (
          <button disabled={busy} className="outline" onClick={() => void library(offset)}>
            Load next library page
          </button>
        )}
        {empty && (pending || (!error && !failed.length)) && (
          <div className="empty">
            {pending ? (
              <Loader />
            ) : (
              <>
                <SearchX />
                No matches found
              </>
            )}
          </div>
        )}
      </div>
    </main>
  )
}

export function Wishlist() {
  const { token, wishes, error, enabled } = useDiscovery()
  const [query, search] = useState('')
  const [filter, choose] = useState<'all' | 'song' | 'album'>('all')
  const [revision, refresh] = useState(0)
  const [checks, mark] = useState<Record<string, Check>>({})
  const [busy, wait] = useState(false)
  const [warning, warn] = useState('')
  useEffect(() => {
    if (!token) return
    const session = discoverySession()
    const original = useDiscovery.getState().wishes
    mark({})
    warn('')
    wait(true)
    const found = new Set<string>()
    const saved = new Map(original.map((w) => [w.entry.id, w.added]))
    void checkEntries(
      session,
      original.map((w) => w.entry),
      (entry, result) => {
        mark((old) => ({ ...old, [entry.id]: result }))
        if (result.error) warn('Some library checks failed. Your unverified wishes are safe.')
        if (fulfilled(entry, result)) found.add(entry.id)
      },
    )
      .then(async () => {
        if (!session.active()) return
        const ids = useDiscovery
          .getState()
          .wishes.filter((w) => found.has(w.entry.id) && saved.get(w.entry.id) === w.added)
          .map((w) => w.entry.id)
        if (ids.length) {
          await changeBook({ type: 'remove', ids })
          if (session.active())
            notify(
              ids.length === 1
                ? 'Found 1 wish in your library and removed it'
                : 'Found ' + ids.length + ' wishes in your library and removed them',
            )
        }
      })
      .catch((e) => {
        if (session.active()) warn(String(e))
      })
      .finally(() => {
        if (session.active()) wait(false)
      })
    return () => session.cancel()
  }, [token, revision])
  const visible = wishes.filter(
    ({ entry: e }) =>
      (filter === 'all' || e.kind === filter) &&
      [e.title, e.artist, e.album, e.note, ...e.tracks.map((t) => t.title + ' ' + t.artist)]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  return (
    <main className="panel library discovery">
      <div className="library-head">
        <h1>Wishlist</h1>
        {busy ? (
          <Loader />
        ) : (
          <Icon
            label="Check library again"
            disabled={!wishes.length}
            click={() => refresh((v) => v + 1)}
          >
            <RotateCw />
          </Icon>
        )}
      </div>
      {!!wishes.length && (
        <div className="wish-tools">
          <div className="switch">
            {(['all', 'song', 'album'] as const).map((k) => (
              <button
                key={k}
                aria-pressed={k === filter}
                className={filter === k ? 'active' : ''}
                onClick={() => choose(k)}
              >
                {k === 'all' ? 'All' : titles[k]}
              </button>
            ))}
          </div>
          <label>
            <Search size={15} />
            <input
              placeholder="Filter wishlist"
              aria-label="Filter wishlist"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
        </div>
      )}
      {warning && <Retry message={warning} retry={() => refresh((v) => v + 1)} />}
      {error ? (
        <Retry message={error} retry={() => void resetDiscovery(!!get().server)} />
      ) : !token ? (
        <div className="empty">
          <Loader />
        </div>
      ) : visible.length ? (
        <div className="scroll-list result-scroll">
          {visible.map((w) => (
            <WishRow key={w.entry.id} wish={w} check={checks[w.entry.id]} />
          ))}
        </div>
      ) : (
        <div className="empty wish-empty">
          <Bookmark size={32} />
          {wishes.length ? (
            'No matching wishes'
          ) : (
            <>
              <h2>Your wishlist is empty</h2>
              <p>
                {enabled
                  ? 'Search for music and use the bookmark to save a song or an album.'
                  : 'Enable MusicBrainz in Settings to discover songs and albums outside your library.'}
              </p>
              <button
                className="outline"
                onClick={() =>
                  enabled
                    ? document.querySelector<HTMLInputElement>('.search input')?.focus()
                    : set({ modal: 'settings' })
                }
              >
                {enabled ? 'Search music' : 'Open Settings'}
              </button>
            </>
          )}
        </div>
      )}
    </main>
  )
}
