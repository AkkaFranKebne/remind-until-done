package tagger_test

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/AkkaFranKebne/remind-until-done/api/internal/llm"
	"github.com/AkkaFranKebne/remind-until-done/api/internal/messages"
	"github.com/AkkaFranKebne/remind-until-done/api/internal/tagger"
	"github.com/AkkaFranKebne/remind-until-done/api/internal/tags"
)

var ctx = context.Background()

func apiDir() string {
	_, here, _, _ := runtime.Caller(0)
	return filepath.Join(filepath.Dir(here), "..", "..")
}

func prompt(t *testing.T) tagger.Prompt {
	t.Helper()
	p, err := tagger.LoadPrompt(apiDir())
	if err != nil {
		t.Fatal(err)
	}
	return p
}

func lines(n int) []messages.Line {
	var out []messages.Line
	for i := 1; i <= n; i++ {
		out = append(out, messages.Line{ID: i, Level: 1, Text: "Line " + strconv.Itoa(i) + ".", Active: true})
	}
	return out
}

var askedID = regexp.MustCompile(`(?m)^(\d+): `)

// answerAll is a model that tags every line it's asked about as dry statements.
func answerAll(prompt string) ([]byte, error) {
	var body struct {
		Tags []tagger.Tag `json:"tags"`
	}
	for _, m := range askedID.FindAllStringSubmatch(prompt, -1) {
		id, _ := strconv.Atoi(m[1])
		body.Tags = append(body.Tags, tagger.Tag{ID: id, Tone: "dry", Form: "statement"})
	}
	return json.Marshal(body)
}

func TestThePromptHoldsTheMeaningsAndOnlyTheLineTexts(t *testing.T) {
	meanings, err := os.ReadFile(filepath.Join(apiDir(), "prompts", "tags.txt"))
	if err != nil {
		t.Fatal(err)
	}
	got := prompt(t).For([]messages.Line{{ID: 17, Text: "Psst. This is still waiting for you."}, {ID: 18, Text: "This is getting serious."}})
	if !strings.Contains(got, strings.TrimSpace(string(meanings))) {
		t.Error("the prompt doesn't quote tags.txt")
	}
	if !strings.Contains(got, "<lines>\n17: Psst. This is still waiting for you.\n18: This is getting serious.\n</lines>") {
		t.Errorf("the lines aren't listed as id: text:\n%s", got)
	}
	if strings.Contains(got, "{{") {
		t.Error("a slot was left unfilled")
	}
}

// A gold line in the examples, with its answer, would let the model copy instead of judge, and
// the eval would score too high (2.0 doc 4.2).
func TestNoExampleIsAGoldLine(t *testing.T) {
	examples := prompt(t).Examples()
	if len(examples) != 3 {
		t.Fatalf("examples = %q, want the 3 from the prompt", examples)
	}
	f, err := os.Open(filepath.Join(apiDir(), "evals", "tagger_gold.csv"))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	gold, err := tagger.ReadGold(f)
	if err != nil {
		t.Fatal(err)
	}
	csv, err := os.Open(filepath.Join(apiDir(), "db", "seed", "messages.csv"))
	if err != nil {
		t.Fatal(err)
	}
	defer csv.Close()
	all, err := messages.ParseCSV(csv)
	if err != nil {
		t.Fatal(err)
	}
	var texts []string
	for _, e := range examples {
		texts = append(texts, e.Text)
	}
	for _, l := range all {
		if _, ok := gold[l.ID]; ok && slices.Contains(texts, l.Text) {
			t.Errorf("gold line %d %q is an example in the prompt", l.ID, l.Text)
		}
	}
}

// An example with a tag that isn't on the lists would teach the model a tone the schema then
// refuses, and nothing else would notice.
func TestEveryExampleUsesListedTags(t *testing.T) {
	for _, e := range prompt(t).Examples() {
		if !tags.IsTone(e.Tone) || !tags.IsForm(e.Form) {
			t.Errorf("example %q -> %q, %q: tone must be one of %v, form one of %v", e.Text, e.Tone, e.Form, tags.Tones, tags.Forms)
		}
	}
}

func TestTheSchemaAllowsOnlyTheTagLists(t *testing.T) {
	item := tagger.Schema()["properties"].(map[string]any)["tags"].(map[string]any)["items"].(map[string]any)["properties"].(map[string]any)
	if !slices.Equal(item["tone"].(map[string]any)["enum"].([]string), tags.Tones) {
		t.Error("tone enum differs from tags.Tones")
	}
	if !slices.Equal(item["form"].(map[string]any)["enum"].([]string), tags.Forms) {
		t.Error("form enum differs from tags.Forms")
	}
}

func TestParseAnswer(t *testing.T) {
	asked := lines(2)
	good := `{"tags":[{"id":1,"tone":"dry","form":"statement"},{"id":2,"tone":"warm","form":"command"}]}`
	got, err := tagger.ParseAnswer([]byte(good), asked)
	if err != nil {
		t.Fatal(err)
	}
	if got[2] != (tagger.Tag{ID: 2, Tone: "warm", Form: "command"}) || len(got) != 2 {
		t.Errorf("got %+v", got)
	}

	for name, answer := range map[string]string{
		"not JSON":               `Sure! Here are the tags:`,
		"an extra field":         `{"tags":[{"id":1,"tone":"dry","form":"statement","why":"x"},{"id":2,"tone":"warm","form":"command"}]}`,
		"a missing line":         `{"tags":[{"id":1,"tone":"dry","form":"statement"}]}`,
		"a line not asked":       `{"tags":[{"id":1,"tone":"dry","form":"statement"},{"id":2,"tone":"warm","form":"command"},{"id":3,"tone":"dry","form":"question"}]}`,
		"a line twice":           `{"tags":[{"id":1,"tone":"dry","form":"statement"},{"id":1,"tone":"warm","form":"command"},{"id":2,"tone":"warm","form":"command"}]}`,
		"a tone not on the list": `{"tags":[{"id":1,"tone":"funny","form":"statement"},{"id":2,"tone":"warm","form":"command"}]}`,
		"a form not on the list": `{"tags":[{"id":1,"tone":"dry","form":"story"},{"id":2,"tone":"warm","form":"command"}]}`,
		"more after the object":  good + `{}`,
	} {
		if _, err := tagger.ParseAnswer([]byte(answer), asked); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}

func TestTagSendsBatchesOf50(t *testing.T) {
	model := &llm.Fake{Answer: answerAll}
	tg := &tagger.Tagger{Model: model, Prompt: prompt(t), MaxCalls: 20}
	got, err := tg.Tag(ctx, lines(120))
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 120 || len(model.Prompts) != 3 {
		t.Errorf("%d tags from %d calls, want 120 from 3", len(got), len(model.Prompts))
	}
	if n := len(askedID.FindAllString(model.Prompts[2], -1)); n != 20 {
		t.Errorf("the last batch asked %d lines, want 20", n)
	}
	usage, calls := tg.Usage()
	if calls != 3 || usage.Input != 30 || usage.Output != 15 {
		t.Errorf("usage %+v over %d calls", usage, calls)
	}
}

func TestTagRetriesABrokenAnswer(t *testing.T) {
	calls := 0
	model := &llm.Fake{Answer: func(p string) ([]byte, error) {
		calls++
		if calls == 1 {
			return []byte(`{"tags":[]}`), nil // every line missing
		}
		return answerAll(p)
	}}
	got, err := (&tagger.Tagger{Model: model, Prompt: prompt(t), MaxCalls: 20}).Tag(ctx, lines(3))
	if err != nil || len(got) != 3 || calls != 2 {
		t.Errorf("got %d tags, %d calls, err %v; want 3 tags after a retry", len(got), calls, err)
	}
}

func TestTagGivesUpAndReturnsNothing(t *testing.T) {
	refuse := &llm.Fake{Answer: func(string) ([]byte, error) { return nil, errors.New("down") }}
	got, err := (&tagger.Tagger{Model: refuse, Prompt: prompt(t), MaxCalls: 20}).Tag(ctx, lines(3))
	if err == nil || got != nil || len(refuse.Prompts) != tagger.Tries {
		t.Errorf("got %v, %d calls, err %v; want nothing after %d tries", got, len(refuse.Prompts), err, tagger.Tries)
	}

	// MaxCalls stops a run before it costs more, even if every answer is good.
	model := &llm.Fake{Answer: answerAll}
	got, err = (&tagger.Tagger{Model: model, Prompt: prompt(t), MaxCalls: 2}).Tag(ctx, lines(120))
	if err == nil || got != nil || len(model.Prompts) != 2 {
		t.Errorf("got %d tags, %d calls, err %v; want a stop at 2 calls", len(got), len(model.Prompts), err)
	}
}

func TestScoreRunsAgreementAndMisses(t *testing.T) {
	gold := map[int]tagger.Tag{
		1: {ID: 1, Tone: "dry", Form: "statement"},
		2: {ID: 2, Tone: "warm", Form: "command"},
	}
	runs := []map[int]tagger.Tag{
		{1: {ID: 1, Tone: "dry", Form: "statement"}, 2: {ID: 2, Tone: "warm", Form: "statement"}},
		{1: {ID: 1, Tone: "dry", Form: "statement"}, 2: {ID: 2, Tone: "playful", Form: "command"}},
	}
	s := tagger.ScoreRuns(gold, runs)
	if !slices.Equal(s.ToneAgreement, []float64{1, 0.5}) || !slices.Equal(s.FormAgreement, []float64{0.5, 1}) {
		t.Errorf("agreement tone %v form %v", s.ToneAgreement, s.FormAgreement)
	}
	if len(s.Misses) != 1 || s.Misses[0].ID != 2 || !slices.Equal(s.Misses[0].Runs, []string{"warm", "playful"}) {
		t.Errorf("misses %+v", s.Misses)
	}
	if s.Passed() {
		t.Error("passed with a run at 50%")
	}
}

func TestConsistencyIsTheShareOfLinesWithOneToneInEveryRun(t *testing.T) {
	gold := map[int]tagger.Tag{}
	for id := 1; id <= 4; id++ {
		gold[id] = tagger.Tag{ID: id, Tone: "dry", Form: "statement"}
	}
	same := func(tone2, tone4 string) map[int]tagger.Tag {
		return map[int]tagger.Tag{1: {Tone: "dry"}, 2: {Tone: tone2}, 3: {Tone: "warm"}, 4: {Tone: tone4}}
	}
	for name, c := range map[string]struct {
		runs []map[int]tagger.Tag
		want float64
	}{
		"all the same":         {[]map[int]tagger.Tag{same("dry", "dry"), same("dry", "dry"), same("dry", "dry")}, 1},
		"one line changes":     {[]map[int]tagger.Tag{same("dry", "dry"), same("playful", "dry"), same("dry", "dry")}, 0.75},
		"two lines change":     {[]map[int]tagger.Tag{same("dry", "dry"), same("dry", "absurd"), same("warm", "dry")}, 0.5},
		"one run is all alike": {[]map[int]tagger.Tag{same("playful", "absurd")}, 1},
		"no runs":              {nil, 0},
	} {
		if got := tagger.ScoreRuns(gold, c.runs).Consistency; got != c.want {
			t.Errorf("%s: consistency %v, want %v", name, got, c.want)
		}
	}
}
