'use strict';

const $ = (id) => document.getElementById(id);

function stat(label, value) {
  const div = document.createElement('div');
  div.className = 'stat';
  const b = document.createElement('b');
  b.textContent = value;
  div.append(b, document.createTextNode(label));
  return div;
}

async function refreshStats() {
  const stats = await (await fetch('/api/stats')).json();
  const box = $('stats');
  box.replaceChildren();
  if (!stats.totalMessages) {
    box.textContent = 'No messages yet. Import an export to begin.';
    return;
  }
  box.append(
    stat('messages', stats.totalMessages),
    stat('chats', stats.chats.length),
    stat('participants', stats.senders.length),
    stat('links', stats.links),
    stat('active days', stats.activeDays),
    stat('median reply (s)', stats.medianReplySeconds ?? '—'),
  );
}

$('importBtn').addEventListener('click', async () => {
  const file = $('file').files[0];
  if (!file) { $('importStatus').textContent = 'Choose a file first.'; return; }
  const content = await file.text();
  const res = await fetch('/api/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename: file.name, content }),
  });
  const data = await res.json();
  $('importStatus').textContent = res.ok
    ? `Imported ${data.added} new messages (${data.format}), ${data.duplicates} duplicates skipped, ${data.total} total.`
    : `Import failed: ${data.error}`;
  await refreshStats();
});

async function search() {
  const params = new URLSearchParams({
    q: $('query').value,
    sender: $('sender').value,
    hasLink: $('links').checked ? '1' : '0',
  });
  const { results } = await (await fetch(`/api/search?${params}`)).json();
  const list = $('results');
  list.replaceChildren();
  if (!results.length) {
    const li = document.createElement('li');
    li.textContent = 'No matching messages.';
    list.append(li);
    return;
  }
  for (const m of results) {
    const li = document.createElement('li');
    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = `${m.timestamp ? m.timestamp.slice(0, 16).replace('T', ' ') : 'undated'} · ${m.chat} · ${m.sender}`;
    const text = document.createElement('div');
    text.className = 'text';
    text.textContent = m.text;
    li.append(meta, text);
    list.append(li);
  }
}

$('searchBtn').addEventListener('click', search);
$('query').addEventListener('keydown', (e) => { if (e.key === 'Enter') search(); });
refreshStats();
