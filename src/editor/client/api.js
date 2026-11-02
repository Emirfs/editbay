// HTTP + SSE calls to the editor server (src/editor/server.js).

async function call(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  const text = await res.text();
  try { data = text ? JSON.parse(text) : null; } catch { data = { error: text }; }
  return { status: res.status, ok: res.ok, data };
}

/** GET a JSON resource; throws with the server's message on failure. */
export async function getJSON(url) {
  const r = await call('GET', url);
  if (!r.ok) throw new Error(r.data?.error ?? `${url}: HTTP ${r.status}`);
  return r.data;
}

export const api = {
  project: () => getJSON('/api/project'),
  saveEpisode: (ep, baseVersion) => call('PUT', '/api/episode', { ep, baseVersion }),
  build: () => call('POST', '/api/build'),
  history: () => getJSON('/api/history'),
  historyFile: (file) => getJSON(`/api/history/${encodeURIComponent(file)}`),
  restore: (file) => call('POST', `/api/history/${encodeURIComponent(file)}/restore`),
  comments: () => getJSON('/api/comments'),
  addComment: (c) => call('POST', '/api/comments', c),
  patchComment: (id, patch) => call('PATCH', `/api/comments/${encodeURIComponent(id)}`, patch),
  deleteComment: (id) => call('DELETE', `/api/comments/${encodeURIComponent(id)}`),
};

const EVENTS = ['episode', 'timeline', 'audio', 'comments', 'analysis', 'lint', 'build', 'code', 'proxy', 'media', 'toon'];

/** PUT a File into the episode's media folder (XHR for upload progress); onProgress(0..1). -> { ok, status, data } */
export function uploadMedia(file, onProgress) {
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open('PUT', `/api/media/${encodeURIComponent(file.name)}`);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    x.onload = () => {
      let data = null;
      try { data = JSON.parse(x.responseText); } catch { data = { error: x.responseText }; }
      resolve({ ok: x.status >= 200 && x.status < 300, status: x.status, data });
    };
    x.onerror = () => resolve({ ok: false, status: 0, data: { error: 'bağlantı koptu' } });
    x.send(file);
  });
}

/**
 * Subscribe to /api/events; handlers[name](data). onState(connected, reconnected) reports the connection; after a
 * drop the caller should re-read state (events sent while disconnected are lost). A closed EventSource (the server
 * answered a reconnect with an error) is recreated.
 */
export function listen(handlers, onState) {
  let dropped = false;
  const open = () => {
    const es = new EventSource('/api/events');
    for (const name of EVENTS) {
      es.addEventListener(name, (e) => {
        let data = {};
        try { data = JSON.parse(e.data || '{}'); } catch { /* keep {} */ }
        handlers[name]?.(data);
      });
    }
    es.onopen = () => { onState?.(true, dropped); dropped = false; };
    es.onerror = () => {
      dropped = true;
      onState?.(false, false);
      if (es.readyState === EventSource.CLOSED) setTimeout(open, 2000);
    };
  };
  open();
}

const encPath = (src) => src.split('/').map(encodeURIComponent).join('/');
/** proxy: whether /api/project lists a fresh proxy (p=0 pins the original, so a stream never switches files). */
export const mediaUrl = (src, proxy = false) => `/media/${encPath(src)}?p=${proxy ? 1 : 0}`;
export const thumbUrl = (src, t) => `/thumb/${encPath(src)}?t=${Math.max(0, t).toFixed(2)}`;
