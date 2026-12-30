# Changelog

## 1.0.0 — 2026-12-30

- First release.
- Importers for WhatsApp `.txt` (Android + iOS), Telegram `result.json`
  (single chat and full account), generic JSON, JSONL and CSV exports.
- Deduplicating local archive format (`mx4-archive` v1).
- Search with sender, chat, date-range and links-only filters.
- Stats: participants, chats, links, media, active days, hourly activity,
  median reply gap.
- Markdown / CSV / JSON export with optional redaction.
- Local web studio on `127.0.0.1` and an MCP stdio server with three tools.
- Zero dependencies; Node.js 18+.
