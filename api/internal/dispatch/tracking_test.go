package dispatch_test

// rud. 2.0 tracking (internal/tracking) on the real path: pushes from Fire, then Done, edits and
// deletes from the reminders service, all on one throwaway database.

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/AkkaFranKebne/remind-until-done/api/internal/dbtest"
	"github.com/AkkaFranKebne/remind-until-done/api/internal/dispatch"
	"github.com/AkkaFranKebne/remind-until-done/api/internal/logging"
	"github.com/AkkaFranKebne/remind-until-done/api/internal/reminders"
	"github.com/AkkaFranKebne/remind-until-done/api/internal/scheduling"
	"github.com/AkkaFranKebne/remind-until-done/api/internal/tracking"
)

// setupTracking is setup with TRACKING on (or off) in both services.
func setupTracking(t *testing.T, on bool) *world {
	t.Helper()
	w := setup(t)
	track := tracking.New(w.pool, on, logging.New(w.logs))
	w.reminders = reminders.NewService(w.pool, &scheduling.Fake{}, track, logging.New(w.logs))
	w.fire = dispatch.New(w.pool, w.pushes, w.nags, testTokens, track, logging.New(w.logs))
	return w
}

// dueReminder is due a little in the past, so every push is surely sent after its due time even if
// the database's clock is a bit behind the test's (Create allows a minute).
func (w *world) dueReminder(t *testing.T) scheduling.Body {
	t.Helper()
	r, err := w.reminders.Create(ctx, w.user, reminders.CreateInput{Title: "Pay rent", DueAt: time.Now().Add(-5 * time.Second), NagIntervalMin: ptr(30)})
	if err != nil {
		t.Fatal(err)
	}
	return scheduling.Body{ReminderID: r.ID, Version: r.ScheduleVersion, N: 0}
}

// fireN sends pushes 1 to n of the reminder (fire tasks n = 0 to n-1).
func (w *world) fireN(t *testing.T, task scheduling.Body, n int) {
	t.Helper()
	for i := range n {
		task.N = i
		task.Version = w.get(t, task.ReminderID).ScheduleVersion
		if err := w.fire.Fire(ctx, task); err != nil {
			t.Fatalf("push %d: %v", i+1, err)
		}
	}
}

// reactions lists the user's rows as "push outcome", oldest first; a row whose reminder is gone
// shows "(deleted)".
func (w *world) reactions(t *testing.T) []string {
	t.Helper()
	rows, err := w.pool.Query(ctx,
		`SELECT push_number, outcome, reminder_id IS NULL, curated_id IS NOT NULL
		 FROM line_reactions WHERE user_id = $1 ORDER BY id`, w.user)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var n int
		var outcome string
		var deleted, hasLine bool
		if err := rows.Scan(&n, &outcome, &deleted, &hasLine); err != nil {
			t.Fatal(err)
		}
		if !hasLine {
			t.Errorf("push %d has no curated line", n)
		}
		s := fmt.Sprintf("%d %s", n, outcome)
		if deleted {
			s += " (deleted)"
		}
		out = append(out, s)
	}
	return out
}

func wantReactions(t *testing.T, got []string, want ...string) {
	t.Helper()
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Errorf("line_reactions = %q, want %q", got, want)
	}
}

func TestTrackingNotesEachPushAndCreditsTheLastOneOnDone(t *testing.T) {
	w := setupTracking(t, true)
	task := w.dueReminder(t)

	w.fireN(t, task, 3)
	wantReactions(t, w.reactions(t), "1 ignored", "2 ignored", "3 open")

	if _, err := w.reminders.MarkDone(ctx, w.user, task.ReminderID); err != nil {
		t.Fatal(err)
	}
	wantReactions(t, w.reactions(t), "1 ignored", "2 ignored", "3 done")

	var level, version int
	if err := w.pool.QueryRow(ctx, `SELECT level, schedule_version FROM line_reactions WHERE push_number = 3`).Scan(&level, &version); err != nil {
		t.Fatal(err)
	}
	if level != 1 || version != task.Version {
		t.Errorf("push 3: level %d version %d, want level 1 version %d", level, version, task.Version)
	}
}

// Fix B: a new nag interval gives the reminder a new version in the middle of a cycle (v1 decision
// 62). Done still finds the line by push number and due time.
func TestTrackingCreditsDoneAfterANewInterval(t *testing.T) {
	w := setupTracking(t, true)
	task := w.dueReminder(t)
	w.fireN(t, task, 2)

	if _, err := w.reminders.Update(ctx, w.user, task.ReminderID, reminders.UpdateInput{NagIntervalMin: ptr(15)}); err != nil {
		t.Fatal(err)
	}
	if w.get(t, task.ReminderID).ScheduleVersion == task.Version {
		t.Fatal("the interval change kept the version: this test no longer tests fix B")
	}
	if _, err := w.reminders.MarkDone(ctx, w.user, task.ReminderID); err != nil {
		t.Fatal(err)
	}
	wantReactions(t, w.reactions(t), "1 ignored", "2 done")
}

func TestTrackingANewDueTimeIgnoresTheOpenLine(t *testing.T) {
	w := setupTracking(t, true)
	task := w.dueReminder(t)
	w.fireN(t, task, 1)

	later := time.Now().Add(time.Hour)
	if _, err := w.reminders.Update(ctx, w.user, task.ReminderID, reminders.UpdateInput{DueAt: &later}); err != nil {
		t.Fatal(err)
	}
	wantReactions(t, w.reactions(t), "1 ignored")

	// Done before any push of the new cycle credits nothing, not the old cycle's line.
	if _, err := w.reminders.MarkDone(ctx, w.user, task.ReminderID); err != nil {
		t.Fatal(err)
	}
	wantReactions(t, w.reactions(t), "1 ignored")
}

func TestTrackingDeleteRemovesOnlyTheOpenLine(t *testing.T) {
	w := setupTracking(t, true)
	task := w.dueReminder(t)
	w.fireN(t, task, 2)

	if err := w.reminders.Delete(ctx, w.user, task.ReminderID); err != nil {
		t.Fatal(err)
	}
	wantReactions(t, w.reactions(t), "1 ignored (deleted)")
}

func TestTrackingWritesNothingWhenOff(t *testing.T) {
	t.Run("TRACKING not on", func(t *testing.T) {
		w := setupTracking(t, false)
		task := w.dueReminder(t)
		w.fireN(t, task, 2)
		if _, err := w.reminders.MarkDone(ctx, w.user, task.ReminderID); err != nil {
			t.Fatal(err)
		}
		wantReactions(t, w.reactions(t))
	})
	t.Run("the user turned Nags that learn off", func(t *testing.T) {
		w := setupTracking(t, true)
		if _, err := w.pool.Exec(ctx, `UPDATE users SET personalised_lines = false WHERE id = $1`, w.user); err != nil {
			t.Fatal(err)
		}
		task := w.dueReminder(t)
		w.fireN(t, task, 2)
		wantReactions(t, w.reactions(t))
		if n := len(w.pushes.Sent()); n != 2 {
			t.Errorf("%d pushes sent, want 2: the switch must never stop a nag", n)
		}
	})
}

func TestTrackingSkipsTheFallbackLine(t *testing.T) {
	w := setupTracking(t, true)
	if _, err := w.pool.Exec(ctx, `DELETE FROM nag_messages`); err != nil {
		t.Fatal(err)
	}
	task := w.dueReminder(t)
	w.fireN(t, task, 1)
	wantReactions(t, w.reactions(t))
}

// api/AGENTS.md, "Nags that learn": a push recorded while the user is turning learning off waits
// for the switch-off to commit, then writes nothing. Without the lock it would read "on", insert,
// and the switch-off's delete wouldn't see the new row.
func TestTrackingWaitsForASwitchOff(t *testing.T) {
	w := setupTracking(t, true)
	task := w.dueReminder(t)

	// What PATCH /me does (users.Repo.Update), held open.
	off, err := w.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = off.Rollback(ctx) }()
	if _, err := off.Exec(ctx, `UPDATE users SET personalised_lines = false WHERE id = $1`, w.user); err != nil {
		t.Fatal(err)
	}
	if _, err := off.Exec(ctx, `DELETE FROM line_reactions WHERE user_id = $1`, w.user); err != nil {
		t.Fatal(err)
	}

	fired := make(chan error, 1)
	go func() { fired <- w.fire.Fire(ctx, task) }()

	deadline := time.Now().Add(10 * time.Second)
	for dbtest.CountAsOwner(t, w.pool, `SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock'`) == 0 {
		if time.Now().After(deadline) {
			t.Fatal("the tracking write never waited for the switch-off")
		}
		time.Sleep(20 * time.Millisecond)
	}
	if err := off.Commit(ctx); err != nil {
		t.Fatal(err)
	}

	if err := <-fired; err != nil {
		t.Fatal(err)
	}
	wantReactions(t, w.reactions(t))
	if w.get(t, task.ReminderID).NagCount != 1 {
		t.Error("the push wasn't counted")
	}
}

// A push recorded while its reminder is being deleted waits for the delete, then notes nothing and
// logs no error: Sent locks the reminder before its rows, in the same order as reminders.Delete, so
// the two can't deadlock (security review of M8 PR 3a). Without that lock, Sent's insert fails on
// the deleted reminder and logs "tracking not saved".
func TestTrackingAPushDuringADeleteWaitsAndNotesNothing(t *testing.T) {
	w := setupTracking(t, true)
	task := w.dueReminder(t)
	var lineID int
	if err := w.pool.QueryRow(ctx, `SELECT id FROM nag_messages WHERE active AND level = 1 LIMIT 1`).Scan(&lineID); err != nil {
		t.Fatal(err)
	}

	// What Delete does, held open: the reminder locked and deleted, not committed yet.
	del, err := w.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = del.Rollback(ctx) }()
	if _, err := del.Exec(ctx, `SELECT 1 FROM reminders WHERE id = $1 FOR UPDATE`, task.ReminderID); err != nil {
		t.Fatal(err)
	}
	if _, err := del.Exec(ctx, `DELETE FROM reminders WHERE id = $1`, task.ReminderID); err != nil {
		t.Fatal(err)
	}

	track := tracking.New(w.pool, true, logging.New(w.logs))
	done := make(chan struct{})
	go func() {
		track.Sent(ctx, tracking.Push{UserID: w.user, ReminderID: task.ReminderID, Version: task.Version, Number: 1, Level: 1, LineID: lineID})
		close(done)
	}()

	deadline := time.Now().Add(10 * time.Second)
	for dbtest.CountAsOwner(t, w.pool, `SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock'`) == 0 {
		if time.Now().After(deadline) {
			t.Fatal("the tracking write never waited for the delete")
		}
		time.Sleep(20 * time.Millisecond)
	}
	if err := del.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	<-done

	wantReactions(t, w.reactions(t))
	if strings.Contains(w.logs.String(), "tracking not saved") {
		t.Errorf("the push during a delete logged an error:\n%s", w.logs.String())
	}
}
