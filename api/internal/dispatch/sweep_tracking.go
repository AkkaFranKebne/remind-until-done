package dispatch

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/AkkaFranKebne/remind-until-done/api/internal/tags"
)

// The sweep's part of rud. 2.0 tracking (2.0 doc 3.3, 3.4). It runs on every sweep whatever
// TRACKING says: the 90-day promise must hold even if tracking is turned off later.
//
// 1. A line still open 48 hours after its push becomes ignored: the longest nag interval is 24
// hours, so no next push is coming. A late Done still turns it into done (2.0 decision 34).
// 2. A line older than 90 days is added to its user's counts in line_totals, then deleted: the
// totals are kept, the details (which line, which reminder, when) go.
//
// Like the rest of retention, a failure only counts and logs, and the next sweep does the rest.

// The two times, 48 hours and 90 days, are written into the SQL as it stands, like retention.go:
// SQL is never built from strings (api/AGENTS.md).

// rollUpBatch is how many users one query finds with rows to roll up.
const rollUpBatch = 200

func (d *Dispatcher) sweepTracking(ctx context.Context, stats *SweepStats) {
	tag, err := d.pool.Exec(ctx,
		`UPDATE line_reactions SET outcome = 'ignored', outcome_at = now()
		 WHERE outcome = 'open' AND sent_at < now() - interval '48 hours'`)
	if err != nil {
		stats.Failed++
		d.log.WarnContext(ctx, "sweep: open lines not ignored", "err", err)
	} else {
		stats.Ignored += int(tag.RowsAffected())
	}

	// Users one by one, so each roll-up is one short transaction. A user that fails is skipped
	// and tried again tomorrow; the batch moves on with the users after it.
	after := "00000000-0000-0000-0000-000000000000"
	for ctx.Err() == nil {
		users, err := d.usersWithOldReactions(ctx, after)
		if err != nil {
			stats.Failed++
			d.log.WarnContext(ctx, "sweep: old lines not found", "err", err)
			return
		}
		for _, user := range users {
			if ctx.Err() != nil {
				return
			}
			n, counted, err := d.rollUp(ctx, user)
			if err != nil {
				stats.Failed++
				d.log.WarnContext(ctx, "sweep: old lines not rolled up", "user_id", user, "err", err)
				continue
			}
			if counted {
				stats.RolledUp += n
			} else {
				stats.Deleted += n // learning off: deleted, not counted
			}
		}
		if len(users) < rollUpBatch {
			return
		}
		after = users[len(users)-1]
	}
}

func (d *Dispatcher) usersWithOldReactions(ctx context.Context, after string) ([]string, error) {
	rows, err := d.pool.Query(ctx,
		`SELECT DISTINCT user_id::text FROM line_reactions
		 WHERE sent_at < now() - interval '90 days' AND user_id > $1::uuid
		 ORDER BY 1 LIMIT $2`, after, rollUpBatch)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

// rollUp adds one user's rows older than 90 days to line_totals and deletes them, in one
// transaction, so a row is never counted twice or lost. It answers how many rows it deleted, and
// whether they were counted.
//
// The user's row is locked FOR SHARE first (api/AGENTS.md, "Nags that learn"): a switch-off
// running right now is waited for, and then read as off. Off, or gone, the old rows are only
// deleted: the switch-off already deleted the totals, and must not get new ones.
//
// now() is the same for the whole transaction, so the INSERT and the DELETE see the same rows.
// A line counts under its tags (tone, form, 2.0 doc 4.1) as they are at roll-up time, and as
// 'unknown' while it has none. Every line is curated until M11 brings generated ones.
func (d *Dispatcher) rollUp(ctx context.Context, userID string) (int, bool, error) {
	tx, err := d.pool.Begin(ctx)
	if err != nil {
		return 0, false, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var learning bool
	err = tx.QueryRow(ctx, `SELECT personalised_lines FROM users WHERE id = $1 FOR SHARE`, userID).Scan(&learning)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return 0, false, err
	}
	if learning {
		if _, err := tx.Exec(ctx,
			`INSERT INTO line_totals (user_id, level, source, picked_by, tone, form, shown, done)
			 SELECT r.user_id, r.level, 'curated', r.picked_by,
			        coalesce(m.tone, $2), coalesce(m.form, $2),
			        count(*), count(*) FILTER (WHERE r.outcome = 'done')
			 FROM line_reactions r
			 LEFT JOIN nag_messages m ON m.id = r.curated_id
			 WHERE r.user_id = $1 AND r.sent_at < now() - interval '90 days'
			 GROUP BY r.user_id, r.level, r.picked_by, coalesce(m.tone, $2), coalesce(m.form, $2)
			 ON CONFLICT (user_id, level, source, picked_by, tone, form) DO UPDATE
			 SET shown = line_totals.shown + EXCLUDED.shown, done =  line_totals.done + EXCLUDED.done
			 `, userID, tags.Unknown); err != nil {
			return 0, false, err
		}
	}
	tag, err := tx.Exec(ctx,
		`DELETE FROM line_reactions WHERE user_id = $1 AND sent_at < now() - interval '90 days'`, userID)
	if err != nil {
		return 0, false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, false, err
	}
	return int(tag.RowsAffected()), learning, nil
}
