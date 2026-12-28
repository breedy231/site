import { useEffect, useState } from "react"
import PropTypes from "prop-types"
import { BookDisplay, WatchDisplay, TrackDisplay } from "./mediaDisplay"
import { readTrackerKey, saveTrackerKey } from "./trackerKey"
import { beginLogin } from "./traktOAuth"
import { loadPlayingGame } from "./games/playing"
import { topTracksHeading } from "./listeningHeading"

const getApiUrl = endpoint => {
  const isDevelopment = import.meta.env.DEV
  return isDevelopment ? `/api/${endpoint}` : `/.netlify/functions/${endpoint}`
}

const isAdmin = () => {
  if (typeof window === "undefined") return false

  const isDev = import.meta.env.DEV
  const urlParams = new URLSearchParams(window.location.search)
  const hasAdminParam = urlParams.has("admin")
  const isLocalhost = window.location.hostname === "localhost"

  return isDev || hasAdminParam || isLocalhost
}

// Re-authenticating replaces the site's Trakt tokens, so the server wants the
// tracker passphrase. Ask for it here (prefilled if this browser has it) and
// keep it for the callback page to send.
const ReauthControls = ({ onReauth }) => {
  const [keyDraft, setKeyDraft] = useState("")

  useEffect(() => {
    setKeyDraft(readTrackerKey())
  }, [])

  const submit = e => {
    e.preventDefault()
    if (!saveTrackerKey(keyDraft)) return
    onReauth()
  }

  return (
    <form onSubmit={submit}>
      <label className="mb-2 block text-sm text-red-700 dark:text-red-300">
        Tracker passphrase
        <input
          type="password"
          value={keyDraft}
          onChange={e => setKeyDraft(e.target.value)}
          autoComplete="current-password"
          className="mt-1 block w-full rounded border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
        />
      </label>
      <button
        type="submit"
        disabled={!keyDraft.trim()}
        className="rounded bg-blue-500 px-3 py-1 text-sm text-white hover:bg-blue-600 disabled:opacity-50"
      >
        Re-authenticate
      </button>
    </form>
  )
}

ReauthControls.propTypes = {
  onReauth: PropTypes.func.isRequired,
}

// Placeholder boxes the size of the real rows, so the cards below don't jump
// down the page when the data arrives. Row sizes match mediaDisplay.jsx.
const LoadingRows = ({ groups }) => (
  <div aria-hidden="true">
    {groups.map(({ rows, imageClass }, group) => (
      <div key={group} className="mb-4">
        <div className="mb-3 h-7 w-32 rounded bg-gray-100 dark:bg-gray-700/40" />
        {Array.from({ length: rows }, (_, row) => (
          <div
            key={row}
            className="mb-3 rounded border border-gray-300 p-3 dark:border-gray-600"
          >
            <div
              className={`${imageClass} rounded-md bg-gray-100 dark:bg-gray-700/40`}
            />
          </div>
        ))}
      </div>
    ))}
  </div>
)

LoadingRows.propTypes = {
  groups: PropTypes.arrayOf(
    PropTypes.shape({
      rows: PropTypes.number.isRequired,
      imageClass: PropTypes.string.isRequired,
    }),
  ).isRequired,
}

const POSTER = "h-24 w-16"
const SLEEVE = "h-[4.25rem] w-16"

const MediaSection = ({
  title,
  error,
  loading,
  placeholder,
  children,
  onReauth,
}) => {
  const showAdminControls = isAdmin()

  return (
    <div className="h-full">
      <h2 className="mb-4 text-xl">{title}</h2>
      {loading ? (
        <div className="h-[calc(100%-2rem)] overflow-hidden">
          <span role="status" className="sr-only">
            Loading {title.toLowerCase()}...
          </span>
          <LoadingRows groups={placeholder} />
        </div>
      ) : error ? (
        <div>
          {showAdminControls ? (
            <div className="rounded border border-red-300 bg-red-50 p-3 dark:border-red-600 dark:bg-red-900/20">
              <div className="mb-2 text-sm text-red-700 dark:text-red-300">
                {error}
              </div>
              {onReauth && <ReauthControls onReauth={onReauth} />}
            </div>
          ) : (
            <div className="text-gray-500 dark:text-gray-300">
              {title} updates temporarily unavailable. Check back soon!
            </div>
          )}
        </div>
      ) : (
        <div className="h-[calc(100%-2rem)] overflow-auto">{children}</div>
      )}
    </div>
  )
}

MediaSection.propTypes = {
  title: PropTypes.string.isRequired,
  error: PropTypes.string,
  loading: PropTypes.bool,
  placeholder: LoadingRows.propTypes.groups,
  children: PropTypes.node,
  onReauth: PropTypes.func,
}

// "Playing": the game whose tracker progress changed most recently (last 30
// days). Rendered by NowPage only when there is one.
const PlayingCard = ({ playing }) => (
  <div className="mb-6 rounded border border-gray-300 p-4 dark:border-gray-600">
    <h2 className="mb-4 text-xl">Playing</h2>
    <a
      href={`/games/${playing.slug}/`}
      className="text-lg font-semibold text-blue-600 hover:underline focus-visible:underline dark:text-blue-400"
    >
      {playing.name}
    </a>
    <div className="mt-2 text-gray-500 dark:text-gray-300">
      {playing.complete
        ? "Complete"
        : playing.nextUp
          ? `Next: ${playing.nextUp.name}`
          : null}
    </div>
    <div className="text-sm text-gray-500 dark:text-gray-300">
      {playing.done} of {playing.total} done
    </div>
  </div>
)

PlayingCard.propTypes = {
  playing: PropTypes.shape({
    slug: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    nextUp: PropTypes.shape({ name: PropTypes.string.isRequired }),
    done: PropTypes.number.isRequired,
    total: PropTypes.number.isRequired,
    complete: PropTypes.bool.isRequired,
  }).isRequired,
}

const NowPage = ({ games = [] }) => {
  const [playing, setPlaying] = useState(null)

  const [watchData, setWatchData] = useState(null)
  const [watchError, setWatchError] = useState(null)
  const [watchLoading, setWatchLoading] = useState(true)

  const [bookData, setBookData] = useState(null)
  const [bookError, setBookError] = useState(null)
  const [bookLoading, setBookLoading] = useState(true)

  const [musicData, setMusicData] = useState(null)
  const [musicError, setMusicError] = useState(null)
  const [musicLoading, setMusicLoading] = useState(true)

  const handleTraktLogin = () => {
    const isDevelopment = import.meta.env.DEV
    const currentHost =
      typeof window !== "undefined" ? window.location.origin : ""

    const redirectUri = isDevelopment
      ? "http://localhost:4321/callback/oauth"
      : `${currentHost}/callback/oauth`

    // Remembers a random `state` in this tab; the callback page checks it.
    const authUrl = beginLogin(window.sessionStorage, {
      clientId: import.meta.env.PUBLIC_TRAKT_CLIENT_ID,
      redirectUri,
    })
    window.location.href = authUrl
  }

  useEffect(() => {
    if (typeof window === "undefined") return

    fetch(getApiUrl("history"))
      .then(res => {
        if (!res.ok) {
          return res.json().then(errorData => {
            throw new Error(errorData.message || `HTTP ${res.status}`)
          })
        }
        return res.json()
      })
      .then(data => setWatchData(data))
      .catch(err => {
        console.error("Trakt API error:", err)
        setWatchError(err.message)
      })
      .finally(() => setWatchLoading(false))

    fetch(getApiUrl("goodreads"))
      .then(res => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`)
        }
        return res.json()
      })
      .then(data => setBookData(data))
      .catch(err => setBookError(err.message))
      .finally(() => setBookLoading(false))

    fetch(getApiUrl("listening"))
      .then(res => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`)
        }
        return res.json()
      })
      .then(data => setMusicData(data))
      .catch(err => setMusicError(err.message))
      .finally(() => setMusicLoading(false))
  }, [])

  useEffect(() => {
    let active = true
    loadPlayingGame(games, getApiUrl, new Date()).then(result => {
      if (active) setPlaying(result)
    })
    return () => {
      active = false
    }
    // Games come from the page at build time; look them up once per mount.
  }, [])

  return (
    <div className="min-h-screen p-6 font-sans text-gray-900 dark:text-white">
      <h1 className="mb-6 text-4xl font-normal">{"What I'm Up To Now"}</h1>

      {playing && <PlayingCard playing={playing} />}

      <div className="grid h-[calc(100vh-8rem)] grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
        <div className="rounded border border-gray-300 p-4 dark:border-gray-600">
          <MediaSection
            title="Reading"
            error={bookError}
            loading={bookLoading}
            placeholder={[
              { rows: 1, imageClass: POSTER },
              { rows: 3, imageClass: POSTER },
            ]}
          >
            {bookData && (
              <>
                {bookData.currentlyReading && (
                  <div className="mb-6">
                    <h3 className="mb-3 text-lg font-semibold">
                      Currently Reading
                    </h3>
                    <BookDisplay
                      book={bookData.currentlyReading}
                      type="current"
                    />
                  </div>
                )}
                {bookData.recentlyRead && bookData.recentlyRead.length > 0 && (
                  <div>
                    <h3 className="mb-3 text-lg font-semibold">
                      Recently Read
                    </h3>
                    {bookData.recentlyRead.map((book, index) => (
                      <BookDisplay key={index} book={book} type="read" />
                    ))}
                  </div>
                )}
              </>
            )}
          </MediaSection>
        </div>

        <div className="rounded border border-gray-300 p-4 dark:border-gray-600">
          <MediaSection
            title="Watching"
            error={watchError}
            loading={watchLoading}
            placeholder={[
              { rows: 3, imageClass: POSTER },
              { rows: 3, imageClass: POSTER },
            ]}
            onReauth={handleTraktLogin}
          >
            {watchData && (
              <>
                <div className="mb-4">
                  <h3 className="mb-2 text-lg">TV Shows</h3>
                  {watchData?.tv?.map((item, index) => (
                    <WatchDisplay key={index} item={item} type="tv" />
                  ))}
                </div>
                <div>
                  <h3 className="mb-2 text-lg">Movies</h3>
                  {watchData?.movies?.map((item, index) => (
                    <WatchDisplay key={index} item={item} type="movies" />
                  ))}
                </div>
              </>
            )}
          </MediaSection>
        </div>

        <div className="rounded border border-gray-300 p-4 dark:border-gray-600">
          <MediaSection
            title="Listening"
            error={musicError}
            loading={musicLoading}
            placeholder={[{ rows: 5, imageClass: SLEEVE }]}
          >
            {musicData && musicData.recentTracks && musicData.topTracks && (
              <>
                {musicData.recentTracks.length > 0 && (
                  <div className="mb-4">
                    <h3 className="mb-2 text-lg">Recent Tracks</h3>
                    {musicData.recentTracks.map((track, index) => (
                      <TrackDisplay key={index} track={track} type="recent" />
                    ))}
                  </div>
                )}
                {musicData.topTracks.length > 0 && (
                  <div>
                    <h3 className="mb-2 text-lg">
                      {topTracksHeading(musicData.updatedAt, new Date())}
                    </h3>
                    {musicData.topTracks.map((track, index) => (
                      <TrackDisplay key={index} track={track} type="top" />
                    ))}
                  </div>
                )}
              </>
            )}
          </MediaSection>
        </div>
      </div>
    </div>
  )
}

NowPage.propTypes = {
  games: PropTypes.arrayOf(
    PropTypes.shape({
      slug: PropTypes.string.isRequired,
      title: PropTypes.string.isRequired,
      route: PropTypes.arrayOf(PropTypes.string),
      regions: PropTypes.arrayOf(
        PropTypes.shape({
          id: PropTypes.string.isRequired,
          items: PropTypes.arrayOf(
            PropTypes.shape({
              id: PropTypes.string.isRequired,
              name: PropTypes.string.isRequired,
            }),
          ),
        }),
      ),
    }),
  ),
}

export default NowPage
