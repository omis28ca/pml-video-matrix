// data: images are allowed by the app CSP; blob: URLs are deliberately not allowed.
export async function displayablePreviewUrl(blob) {
  const url = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read the preview image.'));
    reader.readAsDataURL(blob);
  });
  const image = new Image(); image.src = url;
  try { await image.decode(); } catch { throw new Error('The fetched preview could not be displayed as an image.'); }
  return url;
}

export function sourcesView(state, esc, icon) {
  const sources = state.devices.filter(d => d.kind === 'source');
  return `<section class="sources-view"><div class="page-title row between wrap"><div><div class="eyebrow">See your sources</div><h1>What’s coming in?</h1><p>Transmitter snapshots, with a closer look just a tap away.</p></div><button class="ghost" data-action="refresh">${icon('refresh')} Refresh status</button></div>
    <div class="notice ${state.controller.mode === 'live' ? 'info' : ''}">${state.controller.mode === 'live' ? 'These are periodically fetched transmitter images, not live video or proof of what a TV is displaying. The controller may return an older frame.' : 'Simulation mode. Connect the controller in Administration to see real transmitter images.'}</div>
    <div class="preview-toolbar row between wrap"><h2>Sources <span class="count">${sources.length}</span></h2><div class="row wrap"><label class="field preview-refresh-label"><span>Refresh images</span><select data-preview-interval aria-label="Preview refresh interval"><option value="5">Every 5 seconds</option><option value="10" selected>Every 10 seconds</option><option value="30">Every 30 seconds</option><option value="0">Manually only</option></select></label><button class="primary" data-preview-refresh ${state.controller.mode !== 'live' ? 'disabled' : ''}>Refresh images now</button></div></div>
    <div class="source-grid">${sources.map(source => `<article class="source-card"><button class="source-visual" data-preview-zoom="${esc(source.id)}" aria-label="Enlarge ${esc(source.name)} preview" disabled><img data-preview-image="${esc(source.id)}" alt="${esc(source.name)} transmitter snapshot" hidden><span class="source-placeholder">${icon('source')}<span>${state.controller.mode !== 'live' ? 'Connect for preview' : source.controllerState === 'unconnected' ? 'Transmitter disconnected' : 'Fetching preview…'}</span></span><span class="preview-image-badge" data-preview-badge="${esc(source.id)}">${state.controller.mode !== 'live' ? 'Simulation' : 'No image'}</span></button><div class="source-card-info"><div class="row between"><h2>${esc(source.name)}</h2><span class="badge">${esc(source.controllerState || 'Not checked')}</span></div><p class="muted small" data-preview-message="${esc(source.id)}">${state.controller.mode !== 'live' ? 'No simulated video images are generated.' : 'Waiting for a preview.'}</p></div></article>`).join('')}</div><p class="footer-note">Images refresh while this page is visible. A failed refresh leaves the previous image marked stale. Refresh status to discover changes in device connectivity.</p></section>`;
}

export function mountSources(root, state, onSessionExpired) {
  let running = true, busy = false, interval = 10, timer;
  const abort = new AbortController(), urls = new Map(), latest = new Map(), stale = new Set();
  const sources = state.devices.filter(d => d.kind === 'source');
  const manual = root.querySelector('[data-preview-refresh]');
  const message = (id, text) => { const el = root.querySelector(`[data-preview-message="${id}"]`); if (el) el.textContent = text; };
  const labelTime = value => new Date(value).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit', second:'2-digit' });
  const badge = (id, text) => root.querySelectorAll(`[data-preview-badge="${id}"]`).forEach(el => { el.textContent = text; });
  function schedule() { clearTimeout(timer); if (running && interval && !document.hidden && state.controller.mode === 'live') timer = setTimeout(refresh, interval * 1000); }
  async function load(source) {
    if (source.controllerState === 'unconnected') { message(source.id, 'Disconnected. Refresh status after reconnecting this transmitter.'); return; }
    try {
      const response = await fetch(`/api/source-preview/${encodeURIComponent(source.id)}`, { signal:abort.signal, cache:'no-store' });
      if (response.status === 401) { onSessionExpired(); return; }
      if (!response.ok) { let detail; try { detail = (await response.json()).error; } catch {} throw new Error(detail || 'Preview is not available.'); }
      const blob = await response.blob();
      if (!running) return;
      const fetched = response.headers.get('X-Preview-Fetched-At');
      if (!fetched || !Number.isFinite(Date.parse(fetched))) throw new Error('The preview has no valid fetch timestamp.');
      const newUrl = await displayablePreviewUrl(blob);
      if (!running) return;
      urls.set(source.id, newUrl); latest.set(source.id, fetched); stale.delete(source.id);
      root.querySelectorAll(`[data-preview-image="${source.id}"]`).forEach(img => { img.src = newUrl; img.hidden = false; });
      const button = root.querySelector(`[data-preview-zoom="${source.id}"]`); button.disabled = false; button.classList.add('has-image'); button.classList.remove('is-stale');
      badge(source.id, 'Snapshot'); message(source.id, `Fetched ${labelTime(fetched)} · Tap image to enlarge`);
      root.querySelectorAll(`[data-preview-time="${source.id}"]`).forEach(el => { el.textContent = `Fetched ${labelTime(fetched)}`; });
    } catch (error) {
      if (!running || error.name === 'AbortError') return;
      const previous = latest.get(source.id); stale.add(source.id);
      badge(source.id, previous ? 'Stale image' : 'Unavailable');
      const button = root.querySelector(`[data-preview-zoom="${source.id}"]`); button?.classList.toggle('is-stale', Boolean(previous));
      message(source.id, `${error.message}${previous ? ` Last successful fetch ${labelTime(previous)}.` : ''}`);
      root.querySelectorAll(`[data-preview-time="${source.id}"]`).forEach(el => { el.textContent = 'Stale image — refresh failed'; });
    }
  }
  async function refresh() {
    clearTimeout(timer);
    if (!running || busy || document.hidden || state.controller.mode !== 'live') return;
    busy = true; manual.disabled = true; manual.textContent = 'Refreshing…';
    let next = 0;
    const worker = async () => { while (running && next < sources.length) await load(sources[next++]); };
    try { await Promise.all([worker(), worker()]); }
    finally { busy = false; if (running) { manual.disabled = false; manual.textContent = 'Refresh images now'; schedule(); } }
  }
  const onVisibility = () => { clearTimeout(timer); if (!document.hidden) refresh(); };
  root.querySelector('[data-preview-interval]').addEventListener('change', event => { interval = Number(event.target.value); schedule(); });
  manual.addEventListener('click', refresh);
  root.querySelectorAll('[data-preview-zoom]').forEach(button => button.addEventListener('click', () => {
    const id = button.dataset.previewZoom, source = sources.find(d => d.id === id);
    if (!urls.has(id) || !source) return;
    const modal = document.createElement('dialog'); modal.className = 'source-preview-dialog';
    const head = document.createElement('div'); head.className = 'dialog-head row between';
    const title = document.createElement('h2'); title.textContent = source.name;
    const close = document.createElement('button'); close.textContent = 'Close'; close.addEventListener('click', () => modal.close());
    head.append(title, close);
    const image = document.createElement('img'); image.dataset.previewImage = id; image.src = urls.get(id); image.alt = `${source.name} transmitter snapshot`;
    const caption = document.createElement('p'); caption.className = 'preview-caption'; caption.dataset.previewTime = id; caption.textContent = `${stale.has(id) ? 'Stale image — last successful fetch' : 'Fetched'} ${labelTime(latest.get(id))}`;
    modal.append(head, image, caption); root.append(modal); modal.addEventListener('close', () => modal.remove()); modal.showModal();
  }));
  document.addEventListener('visibilitychange', onVisibility);
  refresh();
  return () => { running = false; clearTimeout(timer); abort.abort(); document.removeEventListener('visibilitychange', onVisibility); urls.clear(); root.querySelectorAll('dialog').forEach(el => el.remove()); };
}
