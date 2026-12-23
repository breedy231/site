import { useCallback, useEffect, useRef, useState } from "react"
import {
  TRACKER_KEY_HEADER,
  readTrackerKey,
  saveTrackerKey,
} from "./trackerKey"
import {
  EXCHANGE_FAILED,
  exchangeErrorMessage,
  exchangeSucceeded,
  readCallback,
} from "./traktOAuth"

const NOT_STARTED_HERE =
  "This sign-in link wasn't started from this browser. Start again from /now?admin."

const OAuthCallback = () => {
  const [status, setStatus] = useState("Processing...")
  const [error, setError] = useState(null)
  const [mounted, setMounted] = useState(false)
  // Set when the same code can be sent again: { message, needsKey }.
  // needsKey: no passphrase saved, or the server rejected it. A request the
  // server rejects does not use up the Trakt code.
  const [retry, setRetry] = useState(null)
  const [keyDraft, setKeyDraft] = useState("")
  // The code is only ever set after the state check passed.
  const [code, setCode] = useState(null)
  const started = useRef(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  const exchange = useCallback(async (authCode, key) => {
    try {
      setRetry(null)
      setStatus("Processing...")

      const apiUrl = import.meta.env.DEV
        ? "/api/trakt-token"
        : "/.netlify/functions/trakt-token"
      const response = await fetch(apiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          [TRACKER_KEY_HEADER]: key,
        },
        body: JSON.stringify({ code: authCode }),
      })

      if (response.status === 401) {
        // Only a real "wrong passphrase" forgets the saved one.
        saveTrackerKey("")
        setRetry({ message: "Wrong passphrase. Try again.", needsKey: true })
        return
      }
      if (response.status === 503) {
        throw new Error("The site's passphrase isn't set up on the server.")
      }

      const contentType = response.headers.get("content-type")
      let data
      if (contentType && contentType.includes("application/json")) {
        data = await response.json()
      } else {
        console.error("Unexpected response type:", contentType)
        throw new Error("Invalid response format from server")
      }

      if (response.status === 502 && data?.retry) {
        setRetry({ message: exchangeErrorMessage(data), needsKey: false })
        return
      }
      if (!response.ok) {
        throw new Error(exchangeErrorMessage(data))
      }
      if (!exchangeSucceeded(data)) {
        throw new Error(EXCHANGE_FAILED)
      }

      // Only a local dev server sends the tokens back.
      if (import.meta.env.DEV && data?.access_token) {
        setStatus(`
Authentication successful! Add these to your .env file:

PUBLIC_TRAKT_ACCESS_TOKEN=${data.access_token}
PUBLIC_TRAKT_REFRESH_TOKEN=${data.refresh_token}

You can now restart your development server.`)
      } else {
        setStatus(
          "Authentication successful! Tokens have been saved automatically. You can return to the Now page.",
        )
      }
    } catch (error) {
      console.error("Error during OAuth callback:", error)
      setError(error.message)
      setStatus("Authentication failed")
    }
  }, [])

  useEffect(() => {
    if (!mounted || started.current) return
    started.current = true

    // Check the link against the state /now?admin stored in this tab, then
    // take the code and state out of the address bar (history, analytics).
    const result = readCallback(window.location.search, window.sessionStorage)
    window.history.replaceState(null, "", window.location.pathname)

    if (!result.ok) {
      // Nothing is sent to the server for a link this browser did not start.
      setStatus("Authentication failed")
      setError(
        result.reason === "no-code"
          ? "No code parameter found in URL"
          : NOT_STARTED_HERE,
      )
      return
    }

    setCode(result.code)
    const key = readTrackerKey()
    if (!key) {
      setRetry({
        message: "Enter the tracker passphrase to finish.",
        needsKey: true,
      })
      return
    }
    exchange(result.code, key)
  }, [mounted, exchange])

  const submitRetry = e => {
    e.preventDefault()
    if (!code) return
    const key = retry?.needsKey ? saveTrackerKey(keyDraft) : readTrackerKey()
    if (!key) return
    setKeyDraft("")
    exchange(code, key)
  }

  if (!mounted) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
        <div className="w-full max-w-xl rounded-lg bg-white p-6 shadow-md">
          <h1 className="mb-4 text-2xl font-bold">Loading...</h1>
          <p>Initializing Trakt authentication...</p>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
        <div className="w-full max-w-xl rounded-lg bg-white p-6 shadow-md">
          <h1 className="mb-4 text-2xl font-bold text-red-600">
            Authentication Error
          </h1>
          <div
            className="rounded border border-red-200 bg-red-50 p-4"
            role="alert"
          >
            {error}
          </div>
          <div className="mt-4">
            <button
              onClick={() => (window.location.href = "/now")}
              className="rounded bg-blue-500 px-4 py-2 text-white hover:bg-blue-600"
            >
              Return to Now Page
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (retry) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
        <form
          onSubmit={submitRetry}
          className="w-full max-w-xl rounded-lg bg-white p-6 shadow-md"
        >
          <h1 className="mb-4 text-2xl font-bold">Trakt Authentication</h1>
          <p className="mb-4" role="alert">
            {retry.message}
          </p>
          {retry.needsKey && (
            <label className="mb-4 block">
              Tracker passphrase
              <input
                type="password"
                value={keyDraft}
                onChange={e => setKeyDraft(e.target.value)}
                autoComplete="current-password"
                className="mt-1 block w-full rounded border border-gray-300 px-2 py-1"
              />
            </label>
          )}
          <button
            type="submit"
            disabled={retry.needsKey && !keyDraft.trim()}
            className="rounded bg-blue-500 px-4 py-2 text-white hover:bg-blue-600 disabled:opacity-50"
          >
            {retry.needsKey ? "Continue" : "Try again"}
          </button>
        </form>
      </div>
    )
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-xl rounded-lg bg-white p-6 shadow-md">
        <h1 className="mb-4 text-2xl font-bold">Trakt Authentication</h1>
        <pre className="rounded bg-gray-100 p-4 break-all whitespace-pre-wrap">
          {status}
        </pre>
      </div>
    </div>
  )
}

export default OAuthCallback
