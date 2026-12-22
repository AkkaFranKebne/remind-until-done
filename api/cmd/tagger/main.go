// tagger labels nag lines with a tone and a form using Gemini on Vertex AI (rud. 2.0 doc 4.2).
// Run it from api/ on your computer, logged in with "gcloud auth application-default login":
//
//	make evals      scores the tagger against the owner's 40 hand-tagged lines (2.0 doc 4.3)
//	make tag-lines  tags every active line that has no tags yet, in db/seed/messages.csv
//
// It always calls the dev project, at the EU endpoint, and stops after maxCalls calls.
// It never runs in a deploy, and never touches a database.
package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/AkkaFranKebne/remind-until-done/api/internal/llm"
	"github.com/AkkaFranKebne/remind-until-done/api/internal/messages"
	"github.com/AkkaFranKebne/remind-until-done/api/internal/tagger"
)

const (
	csvPath  = "db/seed/messages.csv"
	goldPath = "evals/tagger_gold.csv"
	// maxCalls is far above a good run (8 batches for 353 lines, or 3 for the eval), and low
	// enough that a run going wrong costs a few cents at most.
	maxCalls = 20
	timeout  = 10 * time.Minute
)

func main() {
	if len(os.Args) != 2 || (os.Args[1] != "tag" && os.Args[1] != "eval") {
		fmt.Fprintln(os.Stderr, "usage: go run ./cmd/tagger tag|eval (or make tag-lines, make evals)")
		os.Exit(2)
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	if err := run(ctx, os.Args[1]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(ctx context.Context, command string) error {
	lines, err := readLines()
	if err != nil {
		return err
	}
	prompt, err := tagger.LoadPrompt(".")
	if err != nil {
		return err
	}
	model, err := llm.NewVertex(ctx, llm.DevProject)
	if err != nil {
		return err
	}
	t := &tagger.Tagger{Model: model, Prompt: prompt, MaxCalls: maxCalls, Log: func(format string, args ...any) {
		fmt.Printf(format+"\n", args...)
	}}
	fmt.Printf("%s on %s, project %s, location %s, prompt %s\n", command, llm.Model, llm.DevProject, llm.Location, tagger.PromptVersion)

	if command == "eval" {
		err = eval(ctx, t, lines)
	} else {
		err = tag(ctx, t, lines)
	}
	usage, calls := t.Usage()
	fmt.Printf("%d calls, %d tokens in, %d out, %d thinking: about $%.4f\n", calls, usage.Input, usage.Output, usage.Thinking, usage.CostUSD())
	return err
}

func readLines() ([]messages.Line, error) {
	f, err := os.Open(csvPath)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return messages.ParseCSV(f)
}

// eval tags the gold lines tagger.Runs times and prints how often the tagger agreed with the owner.
func eval(ctx context.Context, t *tagger.Tagger, lines []messages.Line) error {
	f, err := os.Open(goldPath)
	if err != nil {
		return err
	}
	gold, err := tagger.ReadGold(f)
	f.Close()
	if err != nil {
		return fmt.Errorf("%s: %w", goldPath, err)
	}
	var goldLines []messages.Line
	for _, l := range lines {
		if _, ok := gold[l.ID]; ok {
			goldLines = append(goldLines, l)
		}
	}
	if len(goldLines) != len(gold) {
		return fmt.Errorf("%s names %d lines, %d found in %s", goldPath, len(gold), len(goldLines), csvPath)
	}
	var runs []map[int]tagger.Tag
	for range tagger.Runs {
		run, err := t.Tag(ctx, goldLines)
		if err != nil {
			return err
		}
		runs = append(runs, run)
	}
	s := tagger.ScoreRuns(gold, runs)
	fmt.Println()
	for i := range runs {
		fmt.Printf("run %d: tone %.0f%%, form %.0f%%\n", i+1, 100*s.ToneAgreement[i], 100*s.FormAgreement[i])
	}
	fmt.Printf("same tone in all %d runs: %.0f%%\n", tagger.Runs, 100*s.Consistency)
	fmt.Printf("targets: tone at least %.0f%% in every run, same tone at least %.0f%%\n\n", 100*tagger.TargetAgreement, 100*tagger.TargetConsistency)
	byID := map[int]string{}
	for _, l := range goldLines {
		byID[l.ID] = l.Text
	}
	for _, m := range s.Misses {
		fmt.Printf("%d %q: you %s, runs %s\n", m.ID, byID[m.ID], m.Owner, strings.Join(m.Runs, ", "))
	}
	if !s.Passed() {
		return errors.New("\nthe eval missed a target: change the prompt or the tag meanings, then run it again")
	}
	fmt.Println("\npassed")
	return nil
}

// tag labels every active line without tags and writes them into messages.csv. Retired lines
// are never sent, so they stay untagged. Nothing is written unless every batch succeeded.
func tag(ctx context.Context, t *tagger.Tagger, lines []messages.Line) error {
	var todo []messages.Line
	for _, l := range lines {
		if l.Active && l.Tone == "" {
			todo = append(todo, l)
		}
	}
	if len(todo) == 0 {
		fmt.Println("every active line already has tags")
		return nil
	}
	fmt.Printf("%d lines to tag\n", len(todo))
	got, err := t.Tag(ctx, todo)
	if err != nil {
		return err
	}
	for i, l := range lines {
		if tag, ok := got[l.ID]; ok {
			lines[i].Tone, lines[i].Form = tag.Tone, tag.Form
		}
	}
	if err := messages.Check(lines); err != nil {
		return err
	}
	var b bytes.Buffer
	if err := messages.WriteCSV(&b, lines); err != nil {
		return err
	}
	if err := os.WriteFile(csvPath, b.Bytes(), 0o644); err != nil {
		return err
	}
	fmt.Printf("%s: %d lines tagged. Next: make messages, then read the diff\n", csvPath, len(got))
	return nil
}
