// Xfinity remote emulator: one virtual remote per IR hub output (1–4).
const storageKey = 'pml-remote-output';
const labels = {
  XF_POWER:'Box power', XF_ALL_POWER:'All power', XF_TV_POWER:'TV power', XF_TV_INPUT:'TV input', XF_TV_VOL_UP:'Volume up', XF_TV_VOL_DOWN:'Volume down', XF_TV_MUTE:'Mute', XF_SWAP:'Swap',
  XF_GUIDE:'Guide', XF_MENU:'Menu', XF_INFO:'Info', XF_SEARCH:'Search',
  XF_UP:'Up', XF_DOWN:'Down', XF_LEFT:'Left', XF_RIGHT:'Right', XF_OK:'OK', XF_EXIT:'Exit', XF_LAST:'Last', XF_FAV:'Favorites',
  XF_CH_UP:'Channel up', XF_CH_DOWN:'Channel down', XF_PAGE_UP:'Page up', XF_PAGE_DOWN:'Page down',
  XF_REWIND:'Rewind', XF_PLAY:'Play', XF_PAUSE:'Pause', XF_FF:'Fast forward', XF_STOP:'Stop', XF_REC:'Record',
  XF_A:'A', XF_B:'B', XF_C:'C', XF_D:'D'
};
for (let digit = 0; digit < 10; digit++) labels[`XF_NUM_${digit}`] = String(digit);
const keyMap = { ArrowUp:'XF_UP', ArrowDown:'XF_DOWN', ArrowLeft:'XF_LEFT', ArrowRight:'XF_RIGHT', Enter:'XF_OK', Escape:'XF_EXIT', Backspace:'XF_LAST', PageUp:'XF_CH_UP', PageDown:'XF_CH_DOWN', '+':'XF_TV_VOL_UP', '=':'XF_TV_VOL_UP', '-':'XF_TV_VOL_DOWN', g:'XF_GUIDE', i:'XF_INFO', m:'XF_MENU', u:'XF_TV_MUTE' };

export function remoteView() {
  return `<section class="page-title"><div class="eyebrow">Xfinity boxes</div><h1>Remote control</h1><p>Use any of the four cable boxes as if you were holding its remote.</p></section><div class="remote-view"><div class="loading-card muted">Connecting to the IR hub…</div></div>`;
}

export function mountRemote(root, state, { esc, toast, onSessionExpired }) {
  let info = null, selected = Number(localStorage.getItem(storageKey)) || 1, alive = true;
  if (selected < 1 || selected > 4) selected = 1;

  async function call(path, body) {
    const response = await fetch(`/api/${path}`, body === undefined ? { cache:'no-store' } : { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body) });
    if (response.status === 401) { onSessionExpired(); throw new Error('Please sign in again.'); }
    let data; try { data = await response.json(); } catch { data = {}; }
    if (!response.ok) throw new Error(data.error || 'The remote command failed.');
    return data;
  }

  const output = () => info.outputs[selected - 1];
  const screensOn = sourceId => sourceId ? state.devices.filter(device => device.kind === 'screen' && device.sourceId === sourceId) : [];
  const activeProgram = sourceId => sourceId ? (state.programReservations || []).find(item => item.status === 'active' && item.sourceId === sourceId) : null;

  function key(command, content = labels[command], extra = '') {
    const missing = info.available && !info.available.includes(command);
    const title = missing ? `${labels[command]} is not programmed on the IR hub` : labels[command];
    return `<button type="button" class="xr-key ${extra}" data-xr="${command}" aria-label="${esc(title)}" title="${esc(title)}" ${missing ? 'disabled' : ''}>${content}</button>`;
  }

  function render() {
    if (!alive) return;
    if (!info.configured) {
      root.innerHTML = `<div class="empty-state"><h2>The IR hub isn’t set up yet.</h2><p>An administrator can connect it under Administration → Remote. Once connected, each Xfinity box gets its own remote here.</p></div>`;
      return;
    }
    const current = output();
    const tabs = info.outputs.map(item => {
      const count = screensOn(item.sourceId).length;
      return `<button type="button" role="tab" class="remote-tab ${item.channel === selected ? 'active' : ''}" data-remote-output="${item.channel}" aria-selected="${item.channel === selected}"><strong>${esc(item.name)}</strong><small>IR output ${item.channel}${item.sourceId ? ` · ${count ? `on ${count} screen${count === 1 ? '' : 's'}` : 'not on screen'}` : ' · not mapped'}</small></button>`;
    }).join('');
    const screens = screensOn(current.sourceId), program = activeProgram(current.sourceId);
    const notices = [
      info.simulation ? '<div class="notice remove-margin">Simulation mode — button presses are not sent to the boxes.</div>' : '',
      info.error ? `<div class="notice remove-margin">${esc(info.error)} Buttons are shown but may not work.</div>` : '',
      program ? `<div class="notice remove-margin"><strong>In use:</strong> ${esc(program.title)} on channel ${esc(program.channelNumber)} until ${esc(new Date(program.endAt).toLocaleTimeString([], { hour:'numeric', minute:'2-digit' }))}. Changing the channel changes it for everyone watching.</div>` : ''
    ].join('');
    const power = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v8M6.3 6.3a8 8 0 1 0 11.4 0"/></svg>';
    const arrow = path => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
    root.innerHTML = `<div class="remote-tabs" role="tablist" aria-label="Xfinity boxes">${tabs}</div>
<div class="remote-layout">
  <div class="xr-remote" role="group" aria-label="Remote for ${esc(current.name)}">
    <div class="xr-head"><span class="xr-brand">xfinity</span></div>
    <div class="xr-row xr-row-3 xr-powers">${key('XF_TV_POWER', `${power}<small>TV</small>`, 'xr-power')}${key('XF_ALL_POWER', `${power}<small>All</small>`, 'xr-power xr-power-all')}${key('XF_POWER', `${power}<small>Box</small>`, 'xr-power')}</div>
    <div class="xr-row xr-row-4">${key('XF_TV_INPUT', 'Input', 'xr-pill')}${key('XF_SEARCH', 'Search', 'xr-pill')}${key('XF_SWAP', 'Swap', 'xr-pill')}${key('XF_TV_MUTE', 'Mute', 'xr-pill')}</div>
    <div class="xr-row xr-row-3">${key('XF_GUIDE', 'Guide', 'xr-pill')}${key('XF_MENU', 'Menu', 'xr-pill')}${key('XF_INFO', 'Info', 'xr-pill')}</div>
    <div class="xr-dpad">
      ${key('XF_UP', arrow('m6 15 6-6 6 6'), 'xr-up')}${key('XF_LEFT', arrow('m15 6-6 6 6 6'), 'xr-left')}${key('XF_OK', 'OK', 'xr-ok')}${key('XF_RIGHT', arrow('m9 6 6 6-6 6'), 'xr-right')}${key('XF_DOWN', arrow('m6 9 6 6 6-6'), 'xr-down')}
    </div>
    <div class="xr-row xr-row-2">${key('XF_LAST', 'Last', 'xr-pill')}${key('XF_EXIT', 'Exit', 'xr-pill')}</div>
    <div class="xr-rockers">
      <div class="xr-rocker">${key('XF_TV_VOL_UP', '+', 'xr-rock')}<span>VOL</span>${key('XF_TV_VOL_DOWN', '−', 'xr-rock')}</div>
      <div class="xr-transport">${key('XF_REWIND', '«')}${key('XF_PLAY', '▶')}${key('XF_FF', '»')}${key('XF_STOP', '■')}${key('XF_PAUSE', 'Ⅱ')}${key('XF_REC', '●', 'xr-rec')}${key('XF_PAGE_UP', 'Pg ▲', 'xr-small')}${key('XF_PAGE_DOWN', 'Pg ▼', 'xr-small')}${key('XF_FAV', 'Fav', 'xr-small')}</div>
      <div class="xr-rocker">${key('XF_CH_UP', '+', 'xr-rock')}<span>CH</span>${key('XF_CH_DOWN', '−', 'xr-rock')}</div>
    </div>
    <div class="xr-keypad">${[1,2,3,4,5,6,7,8,9].map(digit => key(`XF_NUM_${digit}`, String(digit))).join('')}<span></span>${key('XF_NUM_0', '0')}<span></span></div>
    <div class="xr-row xr-row-4 xr-colors">${key('XF_A', 'A', 'xr-a')}${key('XF_B', 'B', 'xr-b')}${key('XF_C', 'C', 'xr-c')}${key('XF_D', 'D', 'xr-d')}</div>
  </div>
  <aside class="remote-side stack">
    <section class="panel stack">
      <div><div class="eyebrow">IR output ${current.channel}</div><h2>${esc(current.name)}</h2><p class="muted small">${screens.length ? `Showing on ${esc(screens.map(screen => screen.name).join(', '))}.` : current.sourceId ? 'Not currently routed to any screen.' : 'This output is not mapped to a matrix source.'}</p></div>
      ${notices}
      <form id="remote-tune-form" class="stack"><label class="field"><span>Go to channel</span><input name="number" inputmode="numeric" pattern="[0-9]{1,4}" maxlength="4" placeholder="e.g. 724" autocomplete="off" required><small>Sends Exit, the digits and OK — the same sequence the TV guide uses.</small></label><button class="primary" type="submit">Change channel</button></form>
    </section>
    <p class="footer-note">Keyboard: arrows, Enter (OK), Esc (Exit), Backspace (Last), digits, Page Up/Down (channel), + / − (volume), U (mute), G (Guide), I (Info), M (Menu). A faded button means the IR hub does not list that command.</p>
  </aside>
</div>`;
  }

  async function press(command, button) {
    button?.classList.add('xr-sending');
    try {
      const result = await call('remote/press', { channel:selected, command });
      if (result.simulated) toast(`Simulation: ${labels[command]} not sent.`);
    } catch (error) { if (alive) toast(error.message); }
    finally { setTimeout(() => button?.classList.remove('xr-sending'), 120); }
  }

  async function onClick(event) {
    const button = event.target.closest('button');
    if (!button || button.disabled || !root.contains(button)) return;
    if (button.dataset.remoteOutput) { selected = Number(button.dataset.remoteOutput); localStorage.setItem(storageKey, String(selected)); render(); }
    else if (button.dataset.xr) await press(button.dataset.xr, button);
  }

  async function onSubmit(event) {
    if (event.target.id !== 'remote-tune-form') return;
    // Handled here; keep the app-wide form handler from processing it too.
    event.preventDefault(); event.stopPropagation();
    const form = event.target, submit = form.querySelector('button'), number = form.number.value.trim();
    submit.disabled = true;
    try {
      const result = await call('remote/tune', { channel:selected, number });
      toast(result.simulated ? `Simulation: channel ${number} not sent.` : `${output().name}: changing to channel ${number}.`);
      form.reset();
    } catch (error) { toast(error.message); }
    finally { submit.disabled = false; }
  }

  function onKey(event) {
    if (!alive || !root.isConnected || !info?.configured || event.ctrlKey || event.metaKey || event.altKey || document.querySelector('dialog[open]')) return;
    const target = event.target;
    if (target.closest?.('input, select, textarea')) return;
    // Let Enter/Space activate a focused button natively instead of also sending OK.
    if (target.closest?.('button') && ['Enter', ' '].includes(event.key)) return;
    const command = /^[0-9]$/.test(event.key) ? `XF_NUM_${event.key}` : keyMap[event.key] || keyMap[event.key.toLowerCase?.()];
    if (!command) return;
    const button = root.querySelector(`[data-xr="${command}"]`);
    if (!button || button.disabled) return;
    event.preventDefault();
    press(command, button);
  }

  root.addEventListener('click', onClick);
  root.addEventListener('submit', onSubmit);
  document.addEventListener('keydown', onKey);
  call('remote').then(data => { info = data; render(); }).catch(error => { if (alive) root.innerHTML = `<div class="error">${esc(error.message)}</div>`; });

  return () => {
    alive = false;
    root.removeEventListener('click', onClick);
    root.removeEventListener('submit', onSubmit);
    document.removeEventListener('keydown', onKey);
  };
}
