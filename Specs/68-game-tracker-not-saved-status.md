# 68: Game tracker: do not say "editing" when saves are failing

## Goal

The status line tells the truth after a failed save or a failed first load.

## True today (read)

`games/GameTracker.jsx` `statusText` has no case for `status === "error"`. A failed save shows "editing" with
all four lights (`VisorHud.jsx` `STATUS_LIGHTS`). Tapping the error banner hides it (`dismissError`) while
the change is still unsaved. After a failed first load the same tap leaves an empty "read-only" tracker with
no reason.

## In

- `games/selectors.js`: pure `statusLabel({ status, canEdit, loaded })`, in this order: `loading` gives
  "loading…"; `saving` gives "saving…"; `error` and not `loaded` gives "not loaded"; `error` and `canEdit`
  gives "not saved"; `canEdit` gives "editing"; else "read-only".
- `GameTracker.jsx` uses it. The two new texts are not in `STATUS_LIGHTS`, so all lights are off; keep it so.
- In `NIGHT_TODOS.md`, remove the `GameTracker.jsx:333` line and the `GameTracker.jsx:327` line.

## Out

The banner, `progressSync.js`, retry timing, new colours.

## Tests

`selectors.test.js`: one row per branch, plus `error` while locked and loaded gives "read-only".

## Done when

- `npm run build` and `npm test` pass; `npx prettier --check` passes on the files you touched.
- This file is moved to `Specs/done/`.
