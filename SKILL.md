# MX-4 — local chat archive

Use this skill when the user asks questions about their own exported chats
("when did Maya mention the invoice?", "who talks most in this group?",
"find the link Arif sent") and an MX-4 archive or a raw chat export file is
available locally.

## Tools

Run the MCP server with `node bin/mx4.js mcp`, or call the CLI directly:

- `mx4_search` — `{ file, query, sender?, limit? }`: messages matching all query words.
- `mx4_stats` — `{ file }`: totals, participants, chats, links, activity, median reply gap.
- `mx4_chats` — `{ file }`: chat and participant list with counts.

CLI equivalents: `node bin/mx4.js search <file> "<query>"`,
`node bin/mx4.js stats <file> --json`, `node bin/mx4.js chats <file>`.

## Rules

- MX-4 is read-only. It cannot send messages or sign in to any messaging
  service; never claim otherwise.
- Quote only the messages needed to answer, and keep other participants'
  private details out of summaries unless the user asks for them.
- For anything the user wants to share outside the conversation, offer the
  redacted export: `node bin/mx4.js export <file> --format md --redact`.
- Timestamps come from the export file as written, with no timezone.
