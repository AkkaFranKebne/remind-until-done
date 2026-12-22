package llm

import (
	"context"
	"sync"
)

// Fake is a JSONModel for tests (2.0 doc 11.6: no network, no cost). Answer decides each reply
// from the prompt; Prompts records what was sent.
type Fake struct {
	Answer func(prompt string) ([]byte, error)

	mu      sync.Mutex
	Prompts []string
}

// GenerateJSON records prompt and returns Answer's reply, billed as 10 tokens in and 5 out.
func (f *Fake) GenerateJSON(_ context.Context, prompt string, _ map[string]any) ([]byte, Usage, error) {
	f.mu.Lock()
	f.Prompts = append(f.Prompts, prompt)
	f.mu.Unlock()
	answer, err := f.Answer(prompt)
	return answer, Usage{Input: 10, Output: 5}, err
}
