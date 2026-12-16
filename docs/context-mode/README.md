# context-mode: X post pack

Ready-to-post drafts about [mksglu/context-mode](https://github.com/mksglu/context-mode), a free, local plugin that keeps large tool output out of a coding agent's context window.

Facts were checked on **16 December 2026**. Star counts and other live numbers are as of that date.

## What context-mode is, in short

Coding agents put every shell dump, file read and web fetch into their context window. context-mode intercepts the large ones. Instead of reading the raw output, the agent writes a short script that prints only the part it needs. The full output goes into a local SQLite full-text index the agent can search later. A session journal gives the agent a small state block (about 2 KB) after the context is compacted.

It isn't a new idea. Cloudflare's Code Mode (Sept 2025) and Anthropic's "Code execution with MCP" (Nov 2025) argued the same thing for MCP tool calls. context-mode applies it to the agent's everyday tools and adds the local index and journal.

## What's in this folder

| File | What it is |
|---|---|
| [`posts/01-story.txt`](posts/01-story.txt) | Story version (default voice). Problem, how it works, users/builders, prior work, caveats |
| [`posts/02-karpathy-style.txt`](posts/02-karpathy-style.txt) | First-principles thinking out loud, one analogy |
| [`posts/03-simon-willison-style.txt`](posts/03-simon-willison-style.txt) | Notes-style: quotes, install commands, internals, cautions |
| [`posts/04-swyx-style.txt`](posts/04-swyx-style.txt) | Trend map and where this fits, with a prediction |
| [`posts/05-hamel-husain-style.txt`](posts/05-hamel-husain-style.txt) | Evals-first skeptic, ends with a test recipe |
| [`posts/06-ethan-mollick-style.txt`](posts/06-ethan-mollick-style.txt) | For readers who aren't engineers, everyday analogies |
| [`all-posts.txt`](all-posts.txt) | All six posts in one file |
| [`titles-and-hooks.md`](titles-and-hooks.md) | Title options by angle, picks, flagged titles, alternative openers |
| [`first-reply.txt`](first-reply.txt) | Links to paste as the first reply after posting |
| [`fact-check.md`](fact-check.md) | Claim-by-claim status, what was left out, sources |

The posts are plain text with no Markdown, bold or italics, so they paste straight into X. The styles are borrowed. They aren't impersonations, so don't tag the people they're named after.

## Which one to post

| If you want… | Pick |
|---|---|
| Your usual voice, the full explanation | 01 Story |
| A reflective post on the idea | 02 Karpathy style |
| Something engineers bookmark | 03 Simon Willison style |
| A post on the trend, with a prediction | 04 swyx style |
| A skeptical post that gives readers a test plan | 05 Hamel Husain style |
| Readers who aren't engineers | 06 Ethan Mollick style |

## Lengths

| Post | Characters | X Premium | LinkedIn (3,000 max) |
|---|---|---|---|
| 01 Story | 3,209 | OK | Over by ~210, trim before posting |
| 02 Karpathy | 2,432 | OK | OK |
| 03 Willison | 2,906 | OK | OK, but close |
| 04 swyx | 2,059 | OK | OK |
| 05 Hamel | 2,190 | OK | OK |
| 06 Mollick | 2,071 | OK | OK |

## Before you post

- **Opinions.** Versions 02, 03 and 04 use "I think", "I like", "I find interesting" and "my take". These are judgments, not claims of having used the tool, but they'll read as yours. Edit them if you don't hold those views.
- **No first-hand use is claimed.** No version says the tool was tried. Keep it that way unless you've used it.
- **Live numbers age.** "41.5K stars" is true as of 16 Dec 2026. In later posts, use "tens of thousands of stars".
- **Benchmarks are self-reported.** The 99.4% figure is the author's, measured in bytes on macOS arm64. Every post says so. Keep that wording if you edit.
- **Links go in the reply**, not the main post. Use [`first-reply.txt`](first-reply.txt).
