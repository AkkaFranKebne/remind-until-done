// Package tags holds the labels every nag line gets (rud. 2.0 doc 4.1): one tone and one form.
// This is the one list in Go. Its meanings, which the prompts quote word for word, are in
// prompts/tags.txt, and V7__line_tags.sql repeats the list as a CHECK; tests keep all three equal.
// Changing the list means retagging every line (2.0 doc 4.3): decide it in the design doc first.
package tags

import "slices"

// Tones say how a line sounds. The writer's prompt is steered by these (2.0 doc 4.1).
var Tones = []string{"dry", "playful", "absurd", "warm", "dramatic", "direct"}

// Forms say what shape a line has. Counted, not yet used to steer the writing.
var Forms = []string{"statement", "question", "command", "mini-story"}

// Unknown is what a line without tags counts as in line_totals.
const Unknown = "unknown"

// IsTone reports whether s is one of Tones.
func IsTone(s string) bool { return slices.Contains(Tones, s) }

// IsForm reports whether s is one of Forms.
func IsForm(s string) bool { return slices.Contains(Forms, s) }
