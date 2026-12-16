# Fact-check notes

Checked on **16 December 2026**. Status key:

- **Confirmed**: seen in a primary source.
- **Source's claim**: stated by the project and not checked independently.
- **Self-reported**: a benchmark the author ran themselves.
- **Unconfirmed**: couldn't be checked.

| Claim | Status | Source |
|---|---|---|
| Free, local plugin that keeps tool output out of the context window | Confirmed (repo description) | GitHub |
| 41.5K stars, 2.8K forks | Confirmed as of 16 Dec 2026 | GitHub page |
| 1.2M npm downloads | Source's claim | README |
| Supports 11 agents | Source's claim. The README's hero image says 10, and only 8 were tested with real binaries | README |
| Hooks block large outputs; 16,384 B output cap; 4 KB chunks; two FTS5 tables, BM25, Reciprocal Rank Fusion (k = 60); ~2 KB state block after compaction | Confirmed (README describes the code) | README |
| Median reply 99.4% smaller than raw, across 36 cases of 10 KB or more | Self-reported, macOS arm64, bench dated 2026-11-01, in bytes | README |
| Debugging session 281,261 B to 3,266 B; `git log --stat` 164,385 B to 268 B; Biome lint 288,523 B to 577 B | Self-reported | README |
| About 70K to 817 tokens | Source's estimate, at 4 bytes per token | README |
| Needs Node 24.15.0 or later | Confirmed | README |
| `ctx_execute` code runs on your host as your user | Confirmed (README's own words) | README |
| License is Elastic License 2.0, source-available | Confirmed (badge and LICENSE). The list of restrictions came from a summary of the page | README |
| Separate paid Context Mode Gateway; cross-session memory is a Gateway feature | Source's claim, partly from a summary of the page | README |
| Hacker News thread: "MCP server that reduces Claude Code context consumption by 98%", 570 points, Feb 2026 | Confirmed: points and title from the thread, date from the README | HN, README |
| HN commenter: info is lost if the agent's filter script is wrong; another user said they removed the plugin | Confirmed (verbatim comments) | HN |
| Early HN report: hooks couldn't intercept MCP tool responses | Commenter's claim from Feb 2026. Not re-checked against the current version | HN |
| Claude Code truncates MCP output at about 25K tokens | Commenter's claim, which the author accepted. Not checked in Anthropic's docs | HN |
| Cloudflare Code Mode (Sept 2025), Anthropic "Code execution with MCP" (Nov 2025) | Confirmed | Cloudflare blog, Anthropic engineering |
| No independent eval of task success with and without the plugin | Unconfirmed absence (none found) | Web search |

## Left out on purpose

- **Gateway cost figures** (24.5% and 37.6% savings). They come from one author account and one model, and were only seen in a summary of the page.
- **Latest version number.** Search results and the README disagreed (1.0.169 against a 2.0.0-next prerelease series).
- **Speed figures** (7.5–12.3 ms hook overhead). They're too niche for these posts.
- **Repo creation date.** It wasn't visible on the page.

## Sources

- https://github.com/mksglu/context-mode
- https://raw.githubusercontent.com/mksglu/context-mode/main/README.md
- https://news.ycombinator.com/item?id=47193064
- https://blog.cloudflare.com/code-mode/
- https://blog.cloudflare.com/code-mode-mcp/
- https://developers.cloudflare.com/agents/api-reference/codemode
- https://www.anthropic.com/engineering/code-execution-with-mcp
- https://socket.dev/npm/package/context-mode
- https://news.ycombinator.com/threads?id=mksglu
