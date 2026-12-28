package refill_test

import (
	"bytes"
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/AkkaFranKebne/remind-until-done/api/internal/dbtest"
	"github.com/AkkaFranKebne/remind-until-done/api/internal/llm"
	"github.com/AkkaFranKebne/remind-until-done/api/internal/logging"
	"github.com/AkkaFranKebne/remind-until-done/api/internal/refill"
)

var ctx = context.Background()

func fake() *llm.FakeEmbedder {
	return &llm.FakeEmbedder{Vector: func(string) []float32 {
		v := make([]float32, llm.EmbedDims)
		v[0] = 1
		return v
	}}
}

func TestRunEmbedsTheMissingLinesAndLogsTheCost(t *testing.T) {
	pool := dbtest.Start(t)
	var logs bytes.Buffer
	embedder := fake()
	job := refill.New(pool, embedder, logging.New(&logs))

	filled, err := job.Run(ctx)
	if err != nil {
		t.Fatal(err)
	}
	active := dbtest.CountAsOwner(t, pool, `SELECT count(*) FROM nag_messages WHERE active`)
	if filled.Lines != active || dbtest.CountAsOwner(t, pool, `SELECT count(*) FROM line_embeddings`) != active {
		t.Errorf("embedded %d, want every active line (%d)", filled.Lines, active)
	}
	if !strings.Contains(logs.String(), `"lines_refilled"`) || !strings.Contains(logs.String(), `"cost_usd"`) {
		t.Errorf("log = %s, want a lines_refilled line with the cost", logs.String())
	}

	// The next night finds nothing to do: no call, no cost.
	if filled, err := job.Run(ctx); err != nil || filled.Lines != 0 {
		t.Errorf("second run = %+v, %v; want nothing embedded", filled, err)
	}
	if len(embedder.Calls) != 1 {
		t.Errorf("%d calls to Gemini, want 1", len(embedder.Calls))
	}
}

func TestOnlyOneRefillRunsAtATime(t *testing.T) {
	pool := dbtest.Start(t)
	embedder := fake()
	job := refill.New(pool, embedder, logging.New(&bytes.Buffer{}))

	// Another refill holds the lock in its open transaction.
	err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		var got bool
		if err := tx.QueryRow(ctx, `SELECT pg_try_advisory_xact_lock(733455)`).Scan(&got); err != nil || !got {
			t.Fatalf("taking the lock: %v, %v", got, err)
		}
		if _, err := job.Run(ctx); !errors.Is(err, refill.ErrRunning) {
			t.Errorf("Run = %v, want ErrRunning", err)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(embedder.Calls) != 0 {
		t.Errorf("%d calls to Gemini while another refill ran, want 0", len(embedder.Calls))
	}

	// Its transaction ended, so the lock is free again.
	if _, err := job.Run(ctx); err != nil {
		t.Errorf("Run after the other one ended = %v, want nil", err)
	}
}

func TestAFailedEmbedSavesNothing(t *testing.T) {
	pool := dbtest.Start(t)
	broken := &llm.FakeEmbedder{Vector: func(string) []float32 { return []float32{1} }} // wrong length
	job := refill.New(pool, broken, logging.New(&bytes.Buffer{}))

	if _, err := job.Run(ctx); err == nil {
		t.Fatal("Run = nil, want the bad answer refused")
	}
	if n := dbtest.CountAsOwner(t, pool, `SELECT count(*) FROM line_embeddings`); n != 0 {
		t.Errorf("%d embeddings saved, want 0: try again tomorrow", n)
	}
}
