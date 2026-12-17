package dispatch_test

// The sweep's part of rud. 2.0 tracking (sweep_tracking.go): the 48-hour rule and the 90-day
// roll-up into line_totals.

import (
	"fmt"
	"testing"
	"time"

	"github.com/AkkaFranKebne/remind-until-done/api/internal/dbtest"
)

// addReaction writes a line_reactions row sent age ago, as if tracking had noted it then.
func (w *world) addReaction(t *testing.T, reminderID string, push, level int, outcome string, age time.Duration) {
	t.Helper()
	if _, err := w.pool.Exec(ctx,
		`INSERT INTO line_reactions (user_id, reminder_id, schedule_version, push_number, level, outcome, sent_at)
		 VALUES ($1, $2, 1, $3, $4, $5, now() - make_interval(secs => $6))`,
		w.user, reminderID, push, level, outcome, age.Seconds()); err != nil {
		t.Fatal(err)
	}
}

// addLineReaction is addReaction for a known curated line (0: no line, as after ON DELETE SET NULL).
func (w *world) addLineReaction(t *testing.T, reminderID string, lineID int, outcome string, age time.Duration) {
	t.Helper()
	var curated *int
	if lineID != 0 {
		curated = &lineID
	}
	if _, err := w.pool.Exec(ctx,
		`INSERT INTO line_reactions (user_id, reminder_id, schedule_version, push_number, level, curated_id, outcome, sent_at)
		 VALUES ($1, $2, 1, 1, 1, $3, $4, now() - make_interval(secs => $5))`,
		w.user, reminderID, curated, outcome, age.Seconds()); err != nil {
		t.Fatal(err)
	}
}

// outcomes lists the user's rows as "push outcome", oldest first, with "(at)" when outcome_at is set.
func (w *world) outcomes(t *testing.T) []string {
	t.Helper()
	rows, err := w.pool.Query(ctx,
		`SELECT push_number, outcome, outcome_at IS NOT NULL FROM line_reactions WHERE user_id = $1 ORDER BY id`, w.user)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var n int
		var outcome string
		var at bool
		if err := rows.Scan(&n, &outcome, &at); err != nil {
			t.Fatal(err)
		}
		s := fmt.Sprintf("%d %s", n, outcome)
		if at {
			s += " (at)"
		}
		out = append(out, s)
	}
	return out
}

// totals lists the user's line_totals rows as "level source picked_by tone form shown/done".
func (w *world) totals(t *testing.T) []string {
	t.Helper()
	rows, err := w.pool.Query(ctx,
		`SELECT level, source, picked_by, tone, form, shown, done FROM line_totals WHERE user_id = $1 ORDER BY level, tone, form`, w.user)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var level, shown, done int
		var source, pickedBy, tone, form string
		if err := rows.Scan(&level, &source, &pickedBy, &tone, &form, &shown, &done); err != nil {
			t.Fatal(err)
		}
		out = append(out, fmt.Sprintf("%d %s %s %s %s %d/%d", level, source, pickedBy, tone, form, shown, done))
	}
	return out
}

func wantList(t *testing.T, what string, got []string, want ...string) {
	t.Helper()
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Errorf("%s = %q, want %q", what, got, want)
	}
}

const day = 24 * time.Hour

func TestSweepIgnoresLinesOpenFor48Hours(t *testing.T) {
	w := setup(t)
	r := w.newReminder(t).ReminderID
	w.addReaction(t, r, 1, 1, "open", 49*time.Hour)
	w.addReaction(t, r, 2, 1, "open", 47*time.Hour)

	stats, err := w.fire.Sweep(ctx)
	if err != nil {
		t.Fatal(err)
	}
	wantList(t, "line_reactions", w.outcomes(t), "1 ignored (at)", "2 open")
	if stats.Ignored != 1 {
		t.Errorf("stats.Ignored = %d, want 1", stats.Ignored)
	}
}

// Two sweeps, a day apart in what they find: the second adds to the first's counts.
func TestSweepRollsUpLinesOlderThan90Days(t *testing.T) {
	w := setup(t)
	r := w.newReminder(t).ReminderID
	w.addReaction(t, r, 1, 1, "ignored", 91*day)
	w.addReaction(t, r, 2, 1, "done", 91*day)
	w.addReaction(t, r, 4, 2, "ignored", 91*day)
	w.addReaction(t, r, 3, 1, "ignored", 89*day) // not yet

	stats, err := w.fire.Sweep(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if stats.RolledUp != 3 {
		t.Errorf("stats.RolledUp = %d, want 3", stats.RolledUp)
	}
	wantList(t, "line_reactions", w.outcomes(t), "3 ignored")
	wantList(t, "line_totals", w.totals(t),
		"1 curated not_eligible unknown unknown 2/1",
		"2 curated not_eligible unknown unknown 1/0")

	// The next night: one more level-1 Done is old enough.
	w.addReaction(t, r, 5, 1, "done", 91*day)
	if _, err := w.fire.Sweep(ctx); err != nil {
		t.Fatal(err)
	}
	wantList(t, "line_totals", w.totals(t),
		"1 curated not_eligible unknown unknown 3/2",
		"2 curated not_eligible unknown unknown 1/0")
}

// A tagged line counts under its tags; an untagged one, or a row whose line is gone, as unknown.
func TestSweepRollsUpLinesUnderTheirTags(t *testing.T) {
	w := setup(t)
	r := w.newReminder(t).ReminderID
	var tagged, untagged int
	if err := w.pool.QueryRow(ctx,
		`SELECT min(id), max(id) FROM nag_messages WHERE level = 1 AND active`).Scan(&tagged, &untagged); err != nil {
		t.Fatal(err)
	}
	if _, err := w.pool.Exec(ctx,
		`UPDATE nag_messages SET tone = 'dry', form = 'statement' WHERE id = $1`, tagged); err != nil {
		t.Fatal(err)
	}
	if _, err := w.pool.Exec(ctx,
		`UPDATE nag_messages SET tone = NULL, form = NULL WHERE id = $1`, untagged); err != nil {
		t.Fatal(err)
	}
	w.addLineReaction(t, r, tagged, "done", 91*day)
	w.addLineReaction(t, r, tagged, "ignored", 91*day)
	w.addLineReaction(t, r, untagged, "ignored", 91*day)
	w.addLineReaction(t, r, 0, "ignored", 91*day)

	if _, err := w.fire.Sweep(ctx); err != nil {
		t.Fatal(err)
	}
	wantList(t, "line_totals", w.totals(t),
		"1 curated not_eligible dry statement 2/1",
		"1 curated not_eligible unknown unknown 2/0")
}

// The switch is off: old rows still go (the 90-day promise), but no counts are kept.
func TestSweepDeletesOldLinesWithoutCountingWhenLearningIsOff(t *testing.T) {
	w := setup(t)
	r := w.newReminder(t).ReminderID
	w.addReaction(t, r, 1, 1, "done", 91*day)
	if _, err := w.pool.Exec(ctx, `UPDATE users SET personalised_lines = false WHERE id = $1`, w.user); err != nil {
		t.Fatal(err)
	}

	stats, err := w.fire.Sweep(ctx)
	if err != nil {
		t.Fatal(err)
	}
	wantList(t, "line_reactions", w.outcomes(t))
	wantList(t, "line_totals", w.totals(t))
	if stats.RolledUp != 0 || stats.Deleted != 1 {
		t.Errorf("stats: rolled up %d, deleted %d; want 0 and 1 (deleted, not counted)", stats.RolledUp, stats.Deleted)
	}
}

// A roll-up while the user is turning learning off waits for the switch-off, then keeps no counts
// (api/AGENTS.md, "Nags that learn"). Without the lock it would read "on" and add totals the
// switch-off's delete can't see.
func TestSweepRollUpWaitsForASwitchOff(t *testing.T) {
	w := setup(t)
	r := w.newReminder(t).ReminderID
	w.addReaction(t, r, 1, 1, "done", 91*day)

	off, err := w.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = off.Rollback(ctx) }()
	for _, q := range []string{
		`UPDATE users SET personalised_lines = false WHERE id = $1`,
		`DELETE FROM line_totals WHERE user_id = $1`,
	} {
		if _, err := off.Exec(ctx, q, w.user); err != nil {
			t.Fatal(err)
		}
	}

	swept := make(chan error, 1)
	go func() {
		_, err := w.fire.Sweep(ctx)
		swept <- err
	}()
	deadline := time.Now().Add(10 * time.Second)
	for dbtest.CountAsOwner(t, w.pool, `SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock'`) == 0 {
		if time.Now().After(deadline) {
			t.Fatal("the roll-up never waited for the switch-off")
		}
		time.Sleep(20 * time.Millisecond)
	}
	if err := off.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if err := <-swept; err != nil {
		t.Fatal(err)
	}
	wantList(t, "line_totals", w.totals(t))
	wantList(t, "line_reactions", w.outcomes(t))
}
