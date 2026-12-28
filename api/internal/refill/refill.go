// Package refill is the nightly job (rud. 2.0 doc 6.2): the sweep books one Cloud Task, which
// calls POST /internal/lines/refill a few seconds later. In M10 the job does only step 2: embed
// the curated lines that have no embedding yet, or whose text changed. M11 adds the steps that
// write lines.
package refill

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/AkkaFranKebne/remind-until-done/api/internal/embeddings"
	"github.com/AkkaFranKebne/remind-until-done/api/internal/llm"
)

const (
	// budget stops a run well inside Cloud Run's request timeout (5 minutes), so it ends with a
	// clean error instead of a cut connection.
	budget = 4 * time.Minute
	// lockKey names the refill's Postgres advisory lock. Any number works, as long as nothing
	// else in rud. uses it; this one spells "refill" on a phone keypad.
	lockKey int64 = 733_455
)

// ErrRunning means another refill holds the lock right now: a Cloud Tasks retry that came while
// the first try was still running, or make refill twice. That run does the work.
var ErrRunning = errors.New("a refill is already running")

// Job runs the refill.
type Job struct {
	pool     *pgxpool.Pool
	store    *embeddings.Store
	embedder llm.Embedder
	log      *slog.Logger
	now      func() time.Time
}

func New(pool *pgxpool.Pool, embedder llm.Embedder, log *slog.Logger) *Job {
	return &Job{pool: pool, store: embeddings.NewStore(pool), embedder: embedder, log: log, now: time.Now}
}

// Run does one refill, one at a time across every instance. It holds a transaction-level
// advisory lock while it runs: the app reaches Neon through its pooler, which hands each
// transaction to any server connection, so a session-level lock could be taken on one
// connection and never released. The lock ends with the transaction, also when the instance
// dies. The work itself (Gemini, then Save in its own transaction) runs while the lock's
// transaction waits, open and idle.
func (j *Job) Run(ctx context.Context) (embeddings.Filled, error) {
	ctx, cancel := context.WithTimeout(ctx, budget)
	defer cancel()
	start := j.now()
	var filled embeddings.Filled
	err := pgx.BeginFunc(ctx, j.pool, func(tx pgx.Tx) error {
		var got bool
		if err := tx.QueryRow(ctx, `SELECT pg_try_advisory_xact_lock($1)`, lockKey).Scan(&got); err != nil {
			return err
		}
		if !got {
			return ErrRunning
		}
		var err error
		filled, err = embeddings.Fill(ctx, j.store, j.embedder)
		return err
	})
	if err != nil {
		return filled, err
	}
	// No llm_calls table until M11 (2.0 doc 8.3): the log line is the record of what it cost.
	j.log.InfoContext(ctx, "lines_refilled", "embedded", filled.Lines, "model", llm.EmbedModel,
		"input_tokens", filled.Usage.Input, "cost_usd", filled.Usage.EmbedCostUSD(),
		"ms", j.now().Sub(start).Milliseconds())
	return filled, nil
}
