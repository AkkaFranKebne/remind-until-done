// Package tagger labels nag lines with a tone and a form (rud. 2.0 doc 4.2): it builds the
// prompt from prompts/tag-lines.v1.txt and prompts/tags.txt, sends lines in batches, and checks
// every answer before using it. It runs only from cmd/tagger, on a computer, against dev.
package tagger

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/AkkaFranKebne/remind-until-done/api/internal/llm"
	"github.com/AkkaFranKebne/remind-until-done/api/internal/messages"
	"github.com/AkkaFranKebne/remind-until-done/api/internal/tags"
)

// PromptVersion names the prompt file. A change to the prompt is a new file and version, and the
// eval runs again before it's used (2.0 doc 4.3).
const PromptVersion = "tag-lines.v1"

const (
	// BatchSize lines go in one call (2.0 doc 4.2): few calls, short answers that are easy to check.
	BatchSize = 50
	// Tries is how often a batch is sent before the run stops: a broken answer is retried.
	Tries = 3
)

// Tag is one line's labels, as the model answers them.
type Tag struct {
	ID   int    `json:"id"`
	Tone string `json:"tone"`
	Form string `json:"form"`
}

// Prompt is the prompt template with the tag meanings filled in.
type Prompt struct {
	text string
}

// LoadPrompt reads the prompt files from apiDir/prompts.
func LoadPrompt(apiDir string) (Prompt, error) {
	template, err := os.ReadFile(filepath.Join(apiDir, "prompts", PromptVersion+".txt"))
	if err != nil {
		return Prompt{}, err
	}
	meanings, err := os.ReadFile(filepath.Join(apiDir, "prompts", "tags.txt"))
	if err != nil {
		return Prompt{}, err
	}
	if !bytes.Contains(template, []byte("{{tags}}")) || !bytes.Contains(template, []byte("{{lines}}")) {
		return Prompt{}, errors.New(PromptVersion + ".txt needs {{tags}} and {{lines}}")
	}
	text := strings.Replace(string(template), "{{tags}}", strings.TrimSpace(string(meanings)), 1)
	return Prompt{text: text}, nil
}

// For returns the prompt for lines: each on its own row as "id: text". Only rud.'s own line
// texts go in, never anything a user wrote (2.0 doc 12.2).
func (p Prompt) For(lines []messages.Line) string {
	var b strings.Builder
	for i, l := range lines {
		if i > 0 {
			b.WriteByte('\n')
		}
		b.WriteString(strconv.Itoa(l.ID) + ": " + l.Text)
	}
	return strings.Replace(p.text, "{{lines}}", b.String(), 1)
}

// Example is one line of the prompt's <examples> block: "text" -> tone, form.
type Example struct {
	Text, Tone, Form string
}

// Examples returns the prompt's <examples> block, so tests can check that none of them is a gold
// line (a leak between the test data and the prompt, 2.0 doc 4.2) and that their tags exist.
func (p Prompt) Examples() []Example {
	_, rest, _ := strings.Cut(p.text, "<examples>")
	block, _, _ := strings.Cut(rest, "</examples>")
	var out []Example
	for line := range strings.Lines(block) {
		text, tagsPart, ok := strings.Cut(strings.TrimSpace(line), " -> ")
		if !ok {
			continue
		}
		tone, form, _ := strings.Cut(tagsPart, ",")
		out = append(out, Example{Text: strings.Trim(text, `"`), Tone: strings.TrimSpace(tone), Form: strings.TrimSpace(form)})
	}
	return out
}

// Schema is the JSON shape the model must answer in: {"tags":[{"id","tone","form"}...]}, with
// tone and form limited to the lists in internal/tags.
func Schema() map[string]any {
	return map[string]any{
		"type":                 "object",
		"additionalProperties": false,
		"required":             []string{"tags"},
		"properties": map[string]any{
			"tags": map[string]any{
				"type": "array",
				"items": map[string]any{
					"type":                 "object",
					"additionalProperties": false,
					"required":             []string{"id", "tone", "form"},
					"properties": map[string]any{
						"id":   map[string]any{"type": "integer"},
						"tone": map[string]any{"type": "string", "enum": tags.Tones},
						"form": map[string]any{"type": "string", "enum": tags.Forms},
					},
				},
			},
		},
	}
}

// ParseAnswer checks the model's answer for the lines that were asked, as Zod would: one object
// with only "tags", every asked id exactly once, no other id, and tags from the lists.
func ParseAnswer(answer []byte, asked []messages.Line) (map[int]Tag, error) {
	dec := json.NewDecoder(bytes.NewReader(answer))
	dec.DisallowUnknownFields()
	var body struct {
		Tags []Tag `json:"tags"`
	}
	if err := dec.Decode(&body); err != nil {
		return nil, fmt.Errorf("not the agreed JSON: %w", err)
	}
	if dec.More() {
		return nil, errors.New("not the agreed JSON: more after the object")
	}
	want := make(map[int]bool, len(asked))
	for _, l := range asked {
		want[l.ID] = true
	}
	got := make(map[int]Tag, len(body.Tags))
	var problems []error
	for _, t := range body.Tags {
		switch {
		case !want[t.ID]:
			problems = append(problems, fmt.Errorf("id %d wasn't asked", t.ID))
		case got[t.ID] != Tag{}:
			problems = append(problems, fmt.Errorf("id %d answered twice", t.ID))
		case !tags.IsTone(t.Tone) || !tags.IsForm(t.Form):
			problems = append(problems, fmt.Errorf("id %d: %q, %q is not on the lists", t.ID, t.Tone, t.Form))
		default:
			got[t.ID] = t
		}
	}
	for _, l := range asked {
		if _, ok := got[l.ID]; !ok {
			problems = append(problems, fmt.Errorf("id %d has no answer", l.ID))
		}
	}
	if len(problems) > 0 {
		return nil, errors.Join(problems...)
	}
	return got, nil
}

// Tagger labels lines with Model.
type Tagger struct {
	Model  llm.JSONModel
	Prompt Prompt
	// MaxCalls stops a run that keeps failing, before it costs more than planned.
	MaxCalls int
	// Log gets one line per call; nil means quiet.
	Log func(format string, args ...any)

	calls int
	usage llm.Usage
}

// Usage returns the tokens billed so far, and the number of calls.
func (t *Tagger) Usage() (llm.Usage, int) { return t.usage, t.calls }

// Tag labels lines, BatchSize at a time. A batch whose answer fails ParseAnswer is sent again,
// up to Tries times; then, or at MaxCalls, the run stops with an error and returns nothing, so
// a half-tagged file is never written.
func (t *Tagger) Tag(ctx context.Context, lines []messages.Line) (map[int]Tag, error) {
	out := make(map[int]Tag, len(lines))
	for start := 0; start < len(lines); start += BatchSize {
		batch := lines[start:min(start+BatchSize, len(lines))]
		var lastErr error
		done := false
		for try := 1; try <= Tries && !done; try++ {
			if t.calls >= t.MaxCalls {
				return nil, fmt.Errorf("stopped at the limit of %d calls (last problem: %v)", t.MaxCalls, lastErr)
			}
			t.calls++
			answer, usage, err := t.Model.GenerateJSON(ctx, t.Prompt.For(batch), Schema())
			t.usage = t.usage.Add(usage)
			if err == nil {
				var got map[int]Tag
				if got, err = ParseAnswer(answer, batch); err == nil {
					for id, tag := range got {
						out[id] = tag
					}
					done = true
				}
			}
			if t.Log != nil {
				t.Log("call %d: lines %d to %d, try %d: %s", t.calls, batch[0].ID, batch[len(batch)-1].ID, try, result(err))
			}
			lastErr = err
		}
		if !done {
			return nil, fmt.Errorf("lines %d to %d: no good answer in %d tries: %w", batch[0].ID, batch[len(batch)-1].ID, Tries, lastErr)
		}
	}
	return out, nil
}

func result(err error) string {
	if err != nil {
		return "refused: " + strings.ReplaceAll(err.Error(), "\n", "; ")
	}
	return "ok"
}
