// Browser features the TypeScript DOM types do not know about. Types only;
// the code still checks that each one exists before using it.

interface Window {
  /** Safari before 14.1 only has the prefixed audio context. */
  webkitAudioContext?: typeof AudioContext
}

interface Navigator {
  /** Safari 16.4+: lets a page play audio with the ringer switch on silent. */
  audioSession?: { type: string }
}

interface ScreenOrientation {
  /** Not in every browser (missing on iOS); only works in fullscreen. */
  lock?(orientation: string): Promise<void>
}

/** `DeviceMotionEvent` as iOS 13+ exposes it: a permission prompt first. */
interface DeviceMotionEventWithPermission {
  requestPermission?: () => Promise<"granted" | "denied">
}
