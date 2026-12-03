import * as fc from 'fast-check'
import { safeAppPath } from './notification'

// Property test (fast-check, decision 103): whatever a push's url says, a tap stays inside the
// app. The strings are built from the characters that trick URL parsers: slashes, backslashes,
// tabs, newlines, "@", "%" and ":".
test('safeAppPath never leaves the app, whatever the push says', () => {
  const HERE = 'https://rud.invalid'
  const tricky = fc.oneof(
    fc.string(),
    fc.string({ unit: fc.constantFrom('/', '\\', '.', '\t', '\n', ':', '@', '%', 'e', '?', '#') }),
    fc.string().map((s) => '/' + s),
    fc.webUrl(),
  )
  fc.assert(
    fc.property(tricky, (value) => {
      const path = safeAppPath(value)
      expect(path.startsWith('/')).toBe(true)
      expect(path.startsWith('//')).toBe(false)
      expect(new URL(path, HERE).origin).toBe(HERE)
    }),
    { numRuns: 2000 },
  )
})
