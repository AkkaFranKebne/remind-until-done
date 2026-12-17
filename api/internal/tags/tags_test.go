package tags_test

import (
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"testing"

	"github.com/AkkaFranKebne/remind-until-done/api/internal/tags"
)

func apiPath(parts ...string) string {
	_, here, _, _ := runtime.Caller(0)
	return filepath.Join(append([]string{filepath.Dir(here), "..", ".."}, parts...)...)
}

func read(t *testing.T, parts ...string) string {
	t.Helper()
	b, err := os.ReadFile(apiPath(parts...))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// The prompts quote prompts/tags.txt word for word (2.0 doc 4.1), so every tag needs exactly one
// meaning there, in the same order, and nothing else may be listed.
func TestEveryTagHasAMeaningInTheMeaningsFile(t *testing.T) {
	file := read(t, "prompts", "tags.txt")
	for _, section := range []struct {
		name string
		want []string
	}{{"tones", tags.Tones}, {"forms", tags.Forms}} {
		m := regexp.MustCompile(`(?s)<` + section.name + `>\n(.*?)</` + section.name + `>`).FindStringSubmatch(file)
		if m == nil {
			t.Errorf("tags.txt has no <%s> section", section.name)
			continue
		}
		var got []string
		for line := range strings.Lines(m[1]) {
			name, meaning, ok := strings.Cut(strings.TrimSpace(line), ": ")
			if !ok || meaning == "" {
				t.Errorf("<%s>: %q is not \"tag: meaning\"", section.name, strings.TrimSpace(line))
				continue
			}
			got = append(got, name)
		}
		if !slices.Equal(got, section.want) {
			t.Errorf("<%s> lists %v, want %v", section.name, got, section.want)
		}
	}
}

// V7 guards the same lists in the database. A later migration that changes the CHECK must
// make this test read that migration instead.
func TestTheDatabaseAllowsTheSameTags(t *testing.T) {
	sql := read(t, "db", "migrations", "V7__line_tags.sql")
	for column, want := range map[string][]string{"tone": tags.Tones, "form": tags.Forms} {
		m := regexp.MustCompile(column + ` IN \(([^)]*)\)`).FindStringSubmatch(sql)
		if m == nil {
			t.Errorf("V7 has no CHECK on %s", column)
			continue
		}
		var got []string
		for v := range strings.SplitSeq(m[1], ",") {
			got = append(got, strings.Trim(strings.TrimSpace(v), "'"))
		}
		if !slices.Equal(got, want) {
			t.Errorf("V7 allows %s %v, want %v", column, got, want)
		}
	}
}

func TestIsToneAndIsForm(t *testing.T) {
	if !tags.IsTone("dry") || tags.IsTone("funny") || tags.IsTone("") || tags.IsTone(tags.Unknown) {
		t.Error("IsTone")
	}
	if !tags.IsForm("mini-story") || tags.IsForm("story") || tags.IsForm("") {
		t.Error("IsForm")
	}
}
