package httpapi

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/AkkaFranKebne/remind-until-done/api/internal/embeddings"
	"github.com/AkkaFranKebne/remind-until-done/api/internal/logging"
	"github.com/AkkaFranKebne/remind-until-done/api/internal/refill"
)

// fakeRefiller answers err and counts its runs.
type fakeRefiller struct {
	err  error
	runs int
}

func (f *fakeRefiller) Run(context.Context) (embeddings.Filled, error) {
	f.runs++
	return embeddings.Filled{}, f.err
}

// callRefill posts to /internal/lines/refill as the invoker and returns the answer and the log.
func callRefill(t *testing.T, refiller Refiller) (*httptest.ResponseRecorder, string) {
	t.Helper()
	var logs bytes.Buffer
	api := New(logging.New(&logs), Deps{DB: fakeDB{}, Invoker: fakeInvoker{}, Refiller: refiller})
	req := httptest.NewRequest("POST", "/internal/lines/refill", nil)
	req.Header.Set("Authorization", "Bearer good")
	rec := httptest.NewRecorder()
	api.Router().ServeHTTP(rec, req)
	return rec, logs.String()
}

func TestRefillWithEmbedLinesOffDoesNothing(t *testing.T) {
	rec, logs := callRefill(t, nil)
	if rec.Code != http.StatusNoContent {
		t.Errorf("status = %d, want 204: nothing to retry", rec.Code)
	}
	if !strings.Contains(logs, "EMBED_LINES is off") {
		t.Errorf("log = %s, want it to say the refill is off", logs)
	}
}

func TestARefillThatRanAnswers204(t *testing.T) {
	f := &fakeRefiller{}
	rec, _ := callRefill(t, f)
	if rec.Code != http.StatusNoContent || f.runs != 1 {
		t.Errorf("status = %d after %d runs, want 204 after 1", rec.Code, f.runs)
	}
}

func TestAFailedRefillIsTriedAgainWithoutTellingWhy(t *testing.T) {
	f := &fakeRefiller{err: errors.New("googleapi: Error 403: Permission denied on projects/rud-dev-4f7k2")}
	rec, logs := callRefill(t, f)
	if rec.Code != http.StatusInternalServerError {
		t.Errorf("status = %d, want 500: Cloud Tasks tries again", rec.Code)
	}
	if strings.Contains(rec.Body.String(), "googleapi") || strings.Contains(rec.Body.String(), "rud-dev") {
		t.Errorf("body = %s, want a plain error, never Google's text", rec.Body.String())
	}
	if !strings.Contains(logs, "Permission denied") {
		t.Errorf("log = %s, want Google's error in the log, where the owner reads it", logs)
	}
}

func TestARefillWhileAnotherRunsAnswers204(t *testing.T) {
	// The other run does the work; if it fails, its own retry still comes (owner's choice, M10 PR 5).
	rec, logs := callRefill(t, &fakeRefiller{err: refill.ErrRunning})
	if rec.Code != http.StatusNoContent {
		t.Errorf("status = %d, want 204: no retry", rec.Code)
	}
	if !strings.Contains(logs, "another job ongoing") {
		t.Errorf("log = %s, want it to say another refill is running", logs)
	}
}
