// Package tracking notes which nag line each push sent and whether a Done followed (rud. 2.0
// doc section 3). It writes the line_reactions table (V6__line_tracking.sql). No AI is involved.
//
// Tracking can never stop a nag (v1 decision 69): every write runs on its own, outside the
// caller's transaction, with a short timeout, and a failure is only logged. It's off unless
// TRACKING=on, and it respects each user's "Nags that learn" switch (users.personalised_lines).
package tracking

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// writeTimeout bounds each tracking write, like the seen-line write in dispatch.
const writeTimeout = 2 * time.Second

type Tracker struct {
	pool *pgxpool.Pool
	on   bool
	log  *slog.Logger
}

// New returns a Tracker. on is config.Tracking (TRACKING=on); off, every method does nothing.
// A nil *Tracker does nothing too, so tests that aren't about tracking can pass nil.
func New(pool *pgxpool.Pool, on bool, log *slog.Logger) *Tracker {
	return &Tracker{pool: pool, on: on, log: log}
}

// Push is one push that FCM accepted.
type Push struct {
	UserID     string
	ReminderID string
	Version    int // the reminder's schedule_version when it was sent
	Number     int // 1 = the first push (the fire task's n + 1)
	Level      int // 1 to 4 (messages.LevelFor)
	LineID     int // the curated line; 0 is the fallback line, which isn't tracked
}

// Sent records a push: the reminder's open line becomes ignored (another push had to follow it),
// and this push's line is added as open (2.0 doc 3.4).
func (t *Tracker) Sent(ctx context.Context, p Push) {
	if t == nil || !t.on || p.LineID == 0 {
		return
	}
	t.run(ctx, "sent", p.ReminderID, func(ctx context.Context) error {
		tx, err := t.pool.Begin(ctx)
		if err != nil {
			return err
		}
		defer func() { _ = tx.Rollback(ctx) }()

		// The switch, read with a lock held until the commit: a switch-off running right now
		// (users.Repo.Update) is waited for, and then read as off. A plain read would see "on"
		// and leave a row its delete can't see (api/AGENTS.md, "Nags that learn").
		var learning bool
		err = tx.QueryRow(ctx, `SELECT personalised_lines FROM users WHERE id = $1 FOR SHARE`, p.UserID).Scan(&learning)
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && !learning) {
			return nil // account gone, or learning is off
		}
		if err != nil {
			return err
		}
		// Then the reminder, before its rows: the same order as reminders.Delete (reminder, then its
		// rows), so a push recorded during a delete waits instead of deadlocking. Gone: nothing to note.
		var exists int
		err = tx.QueryRow(ctx, `SELECT 1 FROM reminders WHERE id = $1 AND user_id = $2 FOR KEY SHARE`, p.ReminderID, p.UserID).Scan(&exists)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx,
			`UPDATE line_reactions SET outcome = 'ignored', outcome_at = now()
			 WHERE reminder_id = $1 AND user_id = $2 AND outcome = 'open'`, p.ReminderID, p.UserID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx,
			`INSERT INTO line_reactions (user_id, reminder_id, schedule_version, push_number, level, curated_id)
			 VALUES ($1, $2, $3, $4, $5, $6)`,
			p.UserID, p.ReminderID, p.Version, p.Number, p.Level, p.LineID); err != nil {
			return err
		}
		return tx.Commit(ctx)
	})
}

// Done credits the line the user saw last before tapping Done (2.0 doc 3.1).
//
// pushCount and dueAt are the reminder's nag_count and due_at after Done. The line is the newest
// row with push_number = pushCount sent at or after dueAt, the start of the current cycle (a new
// due time is always in the future, so older cycles' rows are older). Not the schedule_version:
// a new nag interval gives the reminder a new version in the middle of a cycle (v1 decision 62).
// A count of 0 means no push yet in this cycle: nothing to credit.
func (t *Tracker) Done(ctx context.Context, userID, reminderID string, pushCount int, dueAt time.Time) {
	if t == nil || !t.on || pushCount == 0 {
		return
	}
	t.run(ctx, "done", reminderID, func(ctx context.Context) error {
		_, err := t.pool.Exec(ctx,
			`UPDATE line_reactions
			 SET outcome = 'done', outcome_at = now()
			 WHERE reminder_id = $1 AND user_id = $4
			   AND push_number = $2
			   AND sent_at >= $3`, // no outcome = 'open': a late Done still credits the last line, even after the 48 h rule set it to ignored
			reminderID, pushCount, dueAt, userID)
		return err
	})
}

// Restarted is called after a new due time restarts the reminder's cycle: its open line will
// never get a Done in this cycle, so it becomes ignored (2.0 doc 3.2).
func (t *Tracker) Restarted(ctx context.Context, userID, reminderID string) {
	if t == nil || !t.on {
		return
	}
	t.run(ctx, "restarted", reminderID, func(ctx context.Context) error {
		_, err := t.pool.Exec(ctx,
			`UPDATE line_reactions SET outcome = 'ignored', outcome_at = now()
			 WHERE reminder_id = $1 AND user_id = $2 AND outcome = 'open'`, reminderID, userID)
		return err
	})
}

// run does one write on its own context and timeout, even if the caller's request has ended, and
// only logs a failure (ids only, never a line's text or a title).
func (t *Tracker) run(ctx context.Context, what, reminderID string, write func(context.Context) error) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), writeTimeout)
	defer cancel()
	if err := write(ctx); err != nil {
		t.log.ErrorContext(ctx, "tracking not saved", "what", what, "reminder_id", reminderID, "err", fmt.Sprint(err))
	}
}
