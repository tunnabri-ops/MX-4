# MX-4

**Your chat exports, searchable on your own machine — from the terminal, a local web studio, or an AI agent.**

MX-4 imports chat exports you already have (WhatsApp, Telegram, generic JSON/JSONL/CSV), normalises them into one local archive, and lets you search, measure and re-export them. It runs entirely on your computer with zero dependencies and no account.

> Inspired by [thisnick/agent-wechat](https://github.com/thisnick/agent-wechat), which gives desktop, CLI, API and AI-agent access to a messaging account. MX-4 takes the same "chats you can query with tools" idea in a read-only direction: it works on exports you own and never signs in to any messaging service.

## What it does

- **Import** WhatsApp `.txt` exports (Android and iOS formats, multi-line messages, system lines), Telegram `result.json` (single chat and full-account exports, entity text, media placeholders), generic JSON arrays, JSONL and CSV.
- **Merge without duplicates** — messages are hashed, so importing the same export twice adds nothing the second time.
- **Search** across every imported chat: all words must match, with sender, chat, date-range and links-only filters, ranked by match count.
- **Stats** — messages per chat and participant, links, media placeholders, active days, busiest day, hour-of-day activity, average message length and median reply gap.
- **Export** a clean Markdown transcript, CSV or JSON — optionally **redacted**: participant names become `Participant 1`, `Participant 2`, … (including names mentioned inside messages, and chat titles become `Chat 1`, …), and emails, links and phone-like numbers are masked, so you can share a transcript safely.
- **Local web studio** — import a file in the browser, see archive stats, search, and download exports. Binds to `127.0.0.1` only.
- **MCP server for AI agents** — three stdio tools (`mx4_search`, `mx4_stats`, `mx4_chats`) so an agent can answer questions from your archive without the data leaving your machine. A `SKILL.md` is included for agent setups that read skill files.

## Quick start

Requires Node.js 18 or newer. No install step and no dependencies.

```bash
git clone https://github.com/tunnabri-ops/MX-4.git
cd MX-4

# Try the bundled examples
node bin/mx4.js stats examples/whatsapp.txt
node bin/mx4.js search examples/telegram.json "north gate"

# Import your own export into an archive
node bin/mx4.js import "WhatsApp Chat with Maya.txt" --chat "Maya" --out archive.json

# Search and export the archive
node bin/mx4.js search archive.json "invoice" --links
node bin/mx4.js export archive.json --format md --redact --out transcript.md

# Or open the local studio
node bin/mx4.js serve archive.json
# -> http://127.0.0.1:4174
```

## Getting an export

- **WhatsApp:** open a chat → ⋮ / chat name → Export chat → Without media. You get a `.txt` file.
- **Telegram Desktop:** open a chat → ⋮ → Export chat history → JSON. You get a `result.json` file.
- **Anything else:** a JSON array, JSONL file or CSV with `timestamp`, `sender` and `text` columns (common aliases like `from`, `date`, `message` are accepted).

## AI agent access (MCP)

```bash
node bin/mx4.js mcp
```

Point your MCP client at that command. The tools take a local archive (or raw export) file path plus a query, and return JSON. Nothing is uploaded anywhere.

## Honest limits

- **Read-only.** MX-4 cannot send messages, sign in to WhatsApp/Telegram/WeChat, or fetch new messages. It only reads export files you provide.
- **Media is metadata only.** Exports without media contain placeholders such as `<Media omitted>`; MX-4 counts them but cannot recover the files.
- **Timestamps are taken as written.** Export files carry no timezone, so times are stored as-is (treated as UTC) — search and day grouping are consistent, but the clock time is the one from the export.
- **Date order is inferred.** For ambiguous WhatsApp dates (`03/04/2026`), MX-4 decides day-first vs month-first from any unambiguous line in the same file; a file with only ambiguous dates defaults to month-first.
- The studio keeps the archive in memory; restart it with your archive file to reload. Use `mx4 import` to persist an archive to disk.

## Development

```bash
npm test   # node --test, 19 tests, no dependencies
```

## License

MIT — see [LICENSE](LICENSE).
