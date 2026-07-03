# Milestone 4.1 Plan — Shared Activity Workspace (join by personal code)

Created: 2026-07-03
Status: complete — see `docs/changelog/v0.5.0.md`

---

## Context

Every `StudentDataset` row is currently owned by exactly one student
(`UniqueConstraint(student_id, activity)` in `src/dice_applet/db/models.py`), so there is no
way for two students' rolls to end up on the same graph — Activities 3 & 4 still render from
`graph-mock-data.js` fixtures because of this (see `docs/changelog/v0.4.0.md`). The fix,
per the latest direction, is broader than "just link the two paired-activity players":
**any** activity (1–4) can be jointly worked on by up to 3 students at once, joining is
available from three places (student home / activity tiles / inside an open activity), and
joining when you already have your own data offers a choice — discard it, or keep whatever
doesn't conflict with the data already there.

**Exit criteria:** A student can join another student's personal code for a given activity
from any of the three entry points; up to 3 students then see and can edit the exact same
dataset for that activity; a 4th join attempt on that activity is rejected; joining with
existing data shows a warning with a working "discard" and "append non-conflicting rows"
choice; Activities 3 & 4's graph reflects real shared data instead of `graph-mock-data.js`.

**Assumptions locked in:**
- "Activity selection screen" = the existing student-home view (identity card + activity
  tiles) — no separate intermediate landing page exists, so "login page" and "activity
  selection screen" share one surface with two different join affordances on it (a general
  "join everything" action, and a per-tile "join just this activity" action).
- Joining is blocked across different classrooms (a personal code from another classroom is
  rejected) — sanity check against typos/wrong codes.
- The 3-participant cap is a module-level constant for now; making it teacher-configurable is
  tracked as a new `ROADMAP.md` backlog item.
- When a join replaces/discards a student's own dataset row, any `is_locked` /
  `is_approved` / `unlock_requested` state on that abandoned row is simply dropped along with
  it — the survivor is always the *target* dataset's row and its flags.

---

## Data Model & Migration

Replaced the single-owner assumption with a real participants table — required because up to
3 students share one row, not just 2:

```python
class DatasetParticipant(Base):
    """Links a student to a shared StudentDataset (up to MAX_ACTIVITY_PARTICIPANTS per dataset)."""

    __tablename__ = "dataset_participants"
    __table_args__ = (UniqueConstraint("dataset_id", "student_id", name="uq_dataset_participant"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    dataset_id: Mapped[int] = mapped_column(ForeignKey("student_datasets.id"))
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id"))
    joined_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
```

`StudentDataset.student_id` stays as-is (now meaning "creator"); the existing
`UniqueConstraint(student_id, activity)` is still correct because only the *creator* ever
owns a row that way — everyone else who joins becomes a `DatasetParticipant` row instead of
getting their own `StudentDataset`.

Alembic revision `c4d4c306d8d7_add_dataset_participants` (`migrations/versions/`): creates
the table and backfills one `DatasetParticipant` row per existing `StudentDataset`
(`dataset_id=row.id, student_id=row.student_id`) so pre-existing rows keep working.

---

## Backend Changes

**`src/dice_applet/services/student_data.py`**
- `get_or_create_dataset(session, student_id, activity)` resolves the lookup through
  `DatasetParticipant` instead of `StudentDataset.student_id` directly. If none found,
  creates the `StudentDataset`, flushes, then inserts the creator's own
  `DatasetParticipant` row. This one change made every other read/write path (list, get,
  save, unlock) transparently resolve to whichever shared dataset the student currently
  belongs to — no other call site needed activity-specific branching.
- `MAX_ACTIVITY_PARTICIPANTS = 3` constant.
- `join_activity(session, requester_id, activity, personal_code, mode=None)`:
  1. Look up target `Student` by personal code (404 if not found). Reject joining your own
     code (400). Reject cross-classroom joins (400).
  2. `requester_dataset = get_or_create_dataset(requester_id, activity)`.
  3. `target_dataset = get_or_create_dataset(target.id, activity)` — resolves to whatever
     shared dataset the target currently belongs to (transitive joins land you in the same
     group as whoever they already joined).
  4. If `requester_dataset.id == target_dataset.id` → already in the same group, return
     success immediately (idempotent).
  5. Count existing `DatasetParticipant` rows for `target_dataset`; if
     `>= MAX_ACTIVITY_PARTICIPANTS` → 409.
  6. If the requester has zero measurements → nothing at risk, proceed regardless of `mode`.
  7. If the requester has measurements and `mode is None` → return
     `requires_confirmation=True` plus `own_measurement_count` and a computed
     `appendable_count` (cells whose `(player, roll_number)` don't already exist in the
     target dataset) — no mutation yet.
  8. If `mode == "append"`: insert each requester measurement into `target_dataset` only if
     no measurement already exists there at that `(player, roll_number)` — the rest are
     forfeited.
  9. Delete the requester's own `Measurement` rows, `DatasetParticipant` row, and
     `StudentDataset` row (no DB-level cascade exists, so this is done explicitly in that
     order), then insert a fresh `DatasetParticipant` linking the requester to
     `target_dataset`. Commit.
  10. Return the refreshed dataset detail.

**`src/dice_applet/routers/student_data.py`**
- `POST /student/activities/{activity}/join`, body `JoinActivityRequest
  {personal_code, mode?}` → `join_activity`, returns `JoinActivityResult`. No activity-range
  restriction beyond the existing 1–4 check.
- `_dataset_to_detail` gained `participants: list[ParticipantOut]`, built from
  `DatasetParticipant` joined to `Student`.
- `request_unlock` swapped its direct `StudentDataset.student_id ==` query for
  `get_or_create_dataset`, so any participant (not just the creator) can request an unlock.

**`src/dice_applet/schemas/student.py`**
- `JoinActivityRequest(personal_code: str, mode: Literal["discard", "append"] | None = None)`
- `ParticipantOut(student_id: int, animal_name: str)`
- `DatasetDetail` gained `participants: list[ParticipantOut]`
- `JoinActivityResult(requires_confirmation, own_measurement_count?, appendable_count?, dataset?)`
- `StudentJoinResponse` / `StudentReconnectResponse` gained `student_id` (needed by the
  frontend to identify "self" among participants).

---

## Frontend Changes

**Three join entry points, one shared flow** (`frontend/js/student.js`)
1. Student home tile grid: "Samenwerken" button loops the join call across activities 1–4.
2. Per-tile 🔗 icon: scoped to that one activity, no need to open it.
3. Inside an open activity: same code-entry modal, for a student linking up mid-way.

All three call `POST /student/activities/{activity}/join` via `_joinOneActivity()`. A
`requires_confirmation: true` response opens the confirm modal (`own_measurement_count` /
`appendable_count` interpolated into the copy) with Cancel / Discard / Append, which re-call
with `mode`.

**Shared-state display** — a "shared with: 🦊 Vos, 🐻 Beer" line appears once
`participants.length > 1`, filtering out the current student via the new `session.studentId`.

**Dual-column table + persistent role toggle (Activities 3 & 4)**
- Second `data-player="2"` column added to `measurement-table` for paired activities only.
- The old one-shot `#role-selector` gate is replaced by a persistent segmented toggle inside
  `#activity-content`, always visible for activities ≥ 3. It only swaps the
  `activity_{n}_desc_p{1|2}` text and highlights the matching column header — both columns
  stay editable regardless of the toggle.
- `activityState.saveTimers` tracks two independent debounce timers (one per player column);
  `_appendRow` / `_onCellChange` / `_save` all became column-aware. Auto-extend triggers off
  either column's last row.

**Real graph data for Activities 3 & 4** — `_graphLines()` builds both lines from the live
dual-column table state the same way `_liveGraphData()` already did for Activities 1 & 2.
`frontend/js/graph-mock-data.js` and its `<script>` tag were deleted (last remaining
reference was `student.js`'s old mock branch).

**i18n** — new NL/EN keys for the three join affordances, the confirmation dialog (with
`{n}`/`{m}` placeholders), error strings, and the "shared with" line.

---

## Testing

`tests/test_student_data.py` (new — this router had no prior coverage): join with no
conflicts; 3-participant cap + 409 on a 4th; confirmation-required counts; discard mode;
append mode (merge non-conflicting cells only); self-join rejection; cross-classroom
rejection; `request-unlock` for a joined (non-creator) participant; join working for
activities 1 & 2 as well as 3 & 4. Full suite: **30/30 passing** (was 21/21 before this
milestone).

Manual verification via Playwright across two and three browser contexts (see
`docs/changelog/v0.5.0.md` for the full account): joined a bootstrapped test classroom,
linked students into a shared Activity 3 workspace via the per-tile icon, typed into both
columns from each side and confirmed the graph and table reflected the same data on reload;
separately exercised the discard/append confirmation dialog with real conflicting rows.

---

## Docs updated after implementation

- `ROADMAP.md`: Milestone 4.1 marked ✅ COMPLETE (2026-07-03), bullets rewritten to match the
  broader scope actually built; new backlog item for a teacher-configurable participant cap.
- `docs/changelog/v0.5.0.md` — full Added/Notes/How-to-verify writeup.
- This plan file, updated from "planning" to "complete" after implementation.
