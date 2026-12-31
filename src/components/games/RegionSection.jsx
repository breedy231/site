import PropTypes from "prop-types"
import { useState } from "react"
import ChecklistItem from "./ChecklistItem"
import { kindBadge } from "./kinds"
import { canAddCustom, countDone, isItemDone, steamUnlockAt } from "./selectors"
import {
  MAX_CUSTOM_NAME,
  MAX_CUSTOM_PER_REGION,
} from "../../../netlify/functions/lib/progress-limits.js"

const RegionSection = ({
  region,
  links,
  kinds,
  hideDone,
  state,
  achievements,
  canWrite,
  onToggleClosed,
  onToggleDone,
  onTogglePin,
  onNoteChange,
  onAddCustom,
  onRemoveCustom,
}) => {
  const [draft, setDraft] = useState("")

  const custom = state.custom[region.id] || []
  const items = [...region.items, ...custom]
  const total = items.length
  const doneCount = countDone(items, state, achievements)
  const closed = Boolean(state.closed[region.id])
  const pct = total ? Math.round((doneCount / total) * 100) : 0
  // Pinned items stay visible even when done-hiding is on.
  const visible = hideDone
    ? items.filter(
        item => state.pin === item.id || !isItemDone(item, state, achievements),
      )
    : items

  const full = !canAddCustom(state.custom, region.id)
  const addDisabled = !canWrite || full

  const submit = e => {
    e.preventDefault()
    const name = draft.trim()
    if (!name || !canWrite || full) return
    onAddCustom(name)
    setDraft("")
  }

  return (
    <section className="rounded border border-(--hud-line)">
      <button
        type="button"
        onClick={onToggleClosed}
        className="flex w-full items-center gap-3 p-4 text-left"
      >
        <span className="w-4 shrink-0 text-(--hud-muted)">
          {closed ? "▸" : "▾"}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-lg leading-tight">{region.name}</span>
          <span className="mt-2 block h-1 w-full rounded bg-(--hud-off)">
            <span
              className="block h-1 rounded bg-(--hud-accent)"
              style={{ width: `${pct}%` }}
            />
          </span>
        </span>
        <span className="shrink-0 text-sm text-(--hud-muted) tabular-nums">
          {doneCount}/{total}
        </span>
      </button>

      {!closed && (
        <div className="px-4 pb-3">
          <ul>
            {visible.map(item => (
              <ChecklistItem
                key={item.id}
                item={item}
                badge={kindBadge(kinds, item.kind)}
                links={links}
                done={isItemDone(item, state, achievements)}
                steamUnlock={steamUnlockAt(item, achievements)}
                note={state.notes[item.id]}
                pinned={state.pin === item.id}
                canWrite={canWrite}
                onToggleDone={() => onToggleDone(item.id)}
                onTogglePin={() => onTogglePin(item.id)}
                onNoteChange={value => onNoteChange(item.id, value)}
                onRemove={
                  custom.some(c => c.id === item.id)
                    ? () => onRemoveCustom(item.id)
                    : undefined
                }
              />
            ))}
          </ul>
          {hideDone && visible.length === 0 && (
            <p className="py-2 text-sm text-(--hud-muted)">All done here.</p>
          )}

          <form onSubmit={submit} className="mt-3 flex gap-2">
            <input
              type="text"
              value={draft}
              disabled={addDisabled}
              maxLength={MAX_CUSTOM_NAME}
              onChange={e => setDraft(e.target.value)}
              placeholder={
                full
                  ? `List is full (${MAX_CUSTOM_PER_REGION} items)`
                  : "Add an item"
              }
              className="min-w-0 flex-1 rounded border border-(--hud-line) bg-transparent px-3 py-2 text-base text-(--hud-text) disabled:opacity-40"
            />
            <button
              type="submit"
              disabled={addDisabled}
              className="shrink-0 rounded border border-(--hud-line) px-4 py-2 text-sm disabled:opacity-40"
            >
              Add
            </button>
          </form>
        </div>
      )}
    </section>
  )
}

RegionSection.propTypes = {
  region: PropTypes.shape({
    id: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    items: PropTypes.array.isRequired,
  }).isRequired,
  links: PropTypes.object,
  kinds: PropTypes.object.isRequired,
  hideDone: PropTypes.bool,
  state: PropTypes.object.isRequired,
  achievements: PropTypes.object,
  canWrite: PropTypes.bool,
  onToggleClosed: PropTypes.func.isRequired,
  onToggleDone: PropTypes.func.isRequired,
  onTogglePin: PropTypes.func.isRequired,
  onNoteChange: PropTypes.func.isRequired,
  onAddCustom: PropTypes.func.isRequired,
  onRemoveCustom: PropTypes.func.isRequired,
}

export default RegionSection
