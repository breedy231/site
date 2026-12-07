import { useCallback, useEffect, useState } from "react"
import {
  TRACKER_KEY_HEADER,
  readTrackerKey,
  saveTrackerKey,
} from "./trackerKey"

const OAuthCallback = () => {
  const [status, setStatus] = useState("Processing...")
  const [error, setError] = useState(null)
  const [mounted, setMounted] = useState(false)
  // Set when the server needs the tracker passphrase (none saved, or rejected).
  // The Trakt code is not used up by a rejected request, so we can retry it.
  const [keyPrompt, setKeyPrompt] = useState(null)
  const [keyDraft, setKeyDraft] = useState("")
  const [code, setCode] = useState(null)

  useEffect(() => {
    setMounted(true)
  }, [])

  const exchange = useCallback(async (authCode, key) => {
    try {
      setKeyPrompt(null)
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
        saveTrackerKey("")
        setKeyPrompt("Wrong passphrase. Try again.")
        return
      }

      const contentType = response.headers.get("content-type")
      let data
      if (contentType && contentType.includes("application/json")) {
        data = await response.json()
      } else {
        console.error("Unexpected response type:", contentType)
        throw new Error("Invalid response format from server")
      }

      if (!response.ok) {
        throw new Error(data.error || "Failed to exchange code for token")
      }

      if (import.meta.env.DEV) {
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
    if (!mounted) return

    const params = new URLSearchParams(window.location.search)
    const authCode = params.get("code")

    if (!authCode) {
      setStatus("Error: No authorization code received")
      setError("No code parameter found in URL")
      return
    }

    setCode(authCode)
    const key = readTrackerKey()
    if (!key) {
      setKeyPrompt("Enter the tracker passphrase to finish.")
      return
    }
    exchange(authCode, key)
  }, [mounted, exchange])

  const submitKey = e => {
    e.preventDefault()
    const key = saveTrackerKey(keyDraft)
    if (!key) return
    setKeyDraft("")
    exchange(code, key)
  }

  if (!mounted) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <div className="max-w-xl rounded-lg bg-white p-6 shadow-md">
          <h1 className="mb-4 text-2xl font-bold">Loading...</h1>
          <p>Initializing Trakt authentication...</p>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <div className="max-w-xl rounded-lg bg-white p-6 shadow-md">
          <h1 className="mb-4 text-2xl font-bold text-red-600">
            Authentication Error
          </h1>
          <div className="rounded border border-red-200 bg-red-50 p-4">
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

  if (keyPrompt) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <form
          onSubmit={submitKey}
          className="max-w-xl rounded-lg bg-white p-6 shadow-md"
        >
          <h1 className="mb-4 text-2xl font-bold">Trakt Authentication</h1>
          <p className="mb-4" role="alert">
            {keyPrompt}
          </p>
          <label className="block">
            Tracker passphrase
            <input
              type="password"
              value={keyDraft}
              onChange={e => setKeyDraft(e.target.value)}
              autoComplete="current-password"
              className="mt-1 block w-full rounded border border-gray-300 px-2 py-1"
            />
          </label>
          <button
            type="submit"
            disabled={!keyDraft.trim()}
            className="mt-4 rounded bg-blue-500 px-4 py-2 text-white hover:bg-blue-600 disabled:opacity-50"
          >
            Continue
          </button>
        </form>
      </div>
    )
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50">
      <div className="max-w-xl rounded-lg bg-white p-6 shadow-md">
        <h1 className="mb-4 text-2xl font-bold">Trakt Authentication</h1>
        <pre className="rounded bg-gray-100 p-4 whitespace-pre-wrap">
          {status}
        </pre>
      </div>
    </div>
  )
}

export default OAuthCallback
