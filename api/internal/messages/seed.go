// Package messages holds the nag lines (design doc 3.8). db/seed/messages.csv is the file people
// edit. Flyway loads it from db/migrations/R__nag_messages.sql, which "make messages" generates
// from the CSV (decision 68): that way no new program runs in the deploy after the Google login.
package messages

import (
	"bytes"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"regexp"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/AkkaFranKebne/remind-until-done/api/internal/tags"
)

const (
	maxTextLen = 140 // same limit as the CHECK on nag_messages.text
	// A lock screen shows about this much at a glance, so an active line must fit (decision 89).
	// Retired lines keep their old text, so only active ones are held to it.
	maxActiveLen = 60
)

// Line is one row of messages.csv.
type Line struct {
	ID     int
	Level  int
	Text   string
	Active bool
	// The line's tags (rud. 2.0 doc 4.1), from internal/tags. Empty until tagged.
	Tone string
	Form string
}

const header = "id,level,text,active,tone,form"

// ParseCSV reads messages.csv: the header id,level,text,active,tone,form and then one line per row.
func ParseCSV(r io.Reader) ([]Line, error) {
	rows, err := csv.NewReader(r).ReadAll()
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 || strings.Join(rows[0], ",") != header {
		return nil, errors.New("the first row must be " + header)
	}
	lines := make([]Line, 0, len(rows)-1)
	for i, row := range rows[1:] {
		id, err := strconv.Atoi(row[0])
		if err != nil {
			return nil, fmt.Errorf("row %d: id: %w", i+2, err)
		}
		level, err := strconv.Atoi(row[1])
		if err != nil {
			return nil, fmt.Errorf("row %d: level: %w", i+2, err)
		}
		active, err := strconv.ParseBool(row[3])
		if err != nil {
			return nil, fmt.Errorf("row %d: active: %w", i+2, err)
		}
		lines = append(lines, Line{ID: id, Level: level, Text: row[2], Active: active, Tone: row[4], Form: row[5]})
	}
	return lines, nil
}

var (
	// An exact count is true on one push only, and an edit restarts the count (decision 67).
	// "One" and "two" stay allowed: "one tap", "step two".
	exactCount = regexp.MustCompile(`(?i)\b(three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozen|\d+(st|nd|rd|th)?|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth)\b|second-to-last|penultimate`)
	// Not counts of anything we send.
	notACount = regexp.MustCompile(`(?i)high[- ]five|10/10`)
	// The app says "Waiting" (decision 67).
	pendingWord = regexp.MustCompile(`(?i)\bpending\b`)
	notAWord    = regexp.MustCompile(`[^\pL\pN]+`)
)

// Check returns every line that breaks a rule of design doc 3.8 and decision 67, joined.
func Check(lines []Line) error {
	var problems []error
	report := func(id int, format string, args ...any) {
		problems = append(problems, fmt.Errorf("id %d: "+format, append([]any{id}, args...)...))
	}
	activeAt := map[int]int{}
	seen := map[string]int{}
	for i, l := range lines {
		// Ids are permanent: a line that's gone from the file would stay in the database, still
		// active. So nothing may be removed, and the numbers run 1, 2, 3...
		if l.ID != i+1 {
			report(l.ID, "expected id %d: ids run without gaps, and a line is retired with active=false", i+1)
		}
		if l.Level < 1 || l.Level > 5 {
			report(l.ID, "level must be 1 to 5")
		}
		if n := utf8.RuneCountInString(l.Text); n < 1 || n > maxTextLen {
			report(l.ID, "text must be 1 to %d characters, it has %d", maxTextLen, n)
		}
		if strings.ContainsAny(l.Text, "()") {
			report(l.ID, "no brackets in text")
		}
		if strings.Contains(l.Text, "—") {
			report(l.ID, "no long dashes in text")
		}
		if pendingWord.MatchString(l.Text) {
			report(l.ID, `say "waiting", not "pending"`)
		}
		// Flyway would try to fill in a ${placeholder}.
		if strings.Contains(l.Text, "${") {
			report(l.ID, "no ${ in text")
		}
		if strings.ContainsFunc(l.Text, func(r rune) bool { return r == '\\' || unicode.IsControl(r) }) {
			report(l.ID, "no backslashes or control characters in text")
		}
		// Tags (rud. 2.0 doc 4.1): both or neither, since a line is untagged until the tagger runs.
		// Checked on retired lines too: RenderSQL writes every line's tags, and V7 would refuse a
		// wrong one in the deploy. Only listed names pass, so a tag can never hold a quote.
		if (l.Tone == "") != (l.Form == "") {
			report(l.ID, "a line has both tags, tone and form, or neither")
		}
		if l.Tone != "" && !tags.IsTone(l.Tone) {
			report(l.ID, "tone %q is not one of %v", l.Tone, tags.Tones)
		}
		if l.Form != "" && !tags.IsForm(l.Form) {
			report(l.ID, "form %q is not one of %v", l.Form, tags.Forms)
		}
		if !l.Active {
			continue
		}
		activeAt[l.Level]++
		if n := utf8.RuneCountInString(l.Text); n > maxActiveLen {
			report(l.ID, "an active line has at most %d characters, it has %d", maxActiveLen, n)
		}
		if exactCount.MatchString(notACount.ReplaceAllString(l.Text, "")) {
			report(l.ID, "no exact counts in text")
		}
		key := strings.TrimSpace(notAWord.ReplaceAllString(strings.ToLower(l.Text), " "))
		if first, ok := seen[key]; ok {
			report(l.ID, "same text as id %d", first)
		}
		seen[key] = l.ID
	}
	for level := 1; level <= 5; level++ {
		if activeAt[level] == 0 {
			problems = append(problems, fmt.Errorf("level %d has no active lines", level))
		}
	}
	return errors.Join(problems...)
}

// RenderSQL builds the repeatable Flyway migration. Flyway runs it again whenever its text
// changes. Rows that didn't change get no new version, though each is locked for a moment.
// Lines deleted from the end of the file are retired, or they'd keep being sent: Check can't
// see them, since the ids that are left still have no gap.
//
// This is the one place that builds SQL as text: it runs on a computer, from a reviewed file,
// never on user input. A ' can only end a string by being doubled, and Check refuses \ and ${.
func RenderSQL(lines []Line) []byte {
	var b bytes.Buffer
	b.WriteString("-- Generated from db/seed/messages.csv by \"make messages\". Don't edit: edit the CSV.\n")
	b.WriteString("INSERT INTO nag_messages (id, level, text, active, tone, form) VALUES\n")
	for i, l := range lines {
		sep := ","
		if i == len(lines)-1 {
			sep = ""
		}
		fmt.Fprintf(&b, "(%d, %d, '%s', %t, %s, %s)%s\n", l.ID, l.Level, strings.ReplaceAll(l.Text, "'", "''"), l.Active, sqlTag(l.Tone), sqlTag(l.Form), sep)
	}
	b.WriteString("ON CONFLICT (id) DO UPDATE SET level = EXCLUDED.level, text = EXCLUDED.text, active = EXCLUDED.active,\n")
	b.WriteString("  tone = EXCLUDED.tone, form = EXCLUDED.form\n")
	b.WriteString("WHERE (nag_messages.level, nag_messages.text, nag_messages.active, nag_messages.tone, nag_messages.form)\n")
	b.WriteString("  IS DISTINCT FROM (EXCLUDED.level, EXCLUDED.text, EXCLUDED.active, EXCLUDED.tone, EXCLUDED.form);\n")
	if len(lines) > 0 {
		fmt.Fprintf(&b, "UPDATE nag_messages SET active = false WHERE id > %d AND active;\n", lines[len(lines)-1].ID)
	}
	return b.Bytes()
}

// sqlTag writes a tag for RenderSQL: NULL when the line has none. Check allows only the names in
// internal/tags, but the quote is doubled anyway, like the text's, so RenderSQL stays safe even
// if a later caller forgets Check.
func sqlTag(tag string) string {
	if tag == "" {
		return "NULL"
	}
	return "'" + strings.ReplaceAll(tag, "'", "''") + "'"
}

// WriteCSV writes lines in messages.csv's own format: the text always in double quotes (a quote
// in it doubled), everything else bare. ParseCSV then WriteCSV gives the file back byte for
// byte, so a tool that fills in tags changes only the tags in the diff.
func WriteCSV(w io.Writer, lines []Line) error {
	var b bytes.Buffer
	b.WriteString(header + "\n")
	for _, l := range lines {
		fmt.Fprintf(&b, "%d,%d,\"%s\",%t,%s,%s\n",
			l.ID, l.Level, strings.ReplaceAll(l.Text, `"`, `""`), l.Active, l.Tone, l.Form)
	}
	_, err := w.Write(b.Bytes())
	return err
}
