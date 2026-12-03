export const normalize = text => String(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export function resolve(text, items, label) {
  const value = normalize(text).replace(/^(the|a) /, '');
  const matches = items.filter(item => [item.name, ...(item.aliases || [])].some(name => normalize(name).replace(/^the /, '') === value));
  if (matches.length !== 1) throw new Error(matches.length ? `“${text}” matches multiple ${label}. Use a unique name.` : `I couldn't find ${label} named “${text}”. Choose from the list or ask an administrator to add that alias.`);
  return matches[0];
}
export function routePlan(state, sourceId, targetIds) {
  const source = state.devices.find(d => d.kind === 'source' && d.id === sourceId);
  if (!source) throw new Error('Choose a valid source.');
  if (!Array.isArray(targetIds) || !targetIds.length) throw new Error('Choose at least one screen.');
  const targets = [...new Set(targetIds)].map(id => state.devices.find(d => d.id === id && d.kind === 'screen'));
  if (targets.some(d => !d)) throw new Error('Only video screens can be targeted here.');
  return { title: `Show ${source.name}`, routes: targets.map(d => ({ targetId: d.id, targetName: d.name, sourceId: source.id, sourceName: source.name })) };
}
export function textPlan(state, command) {
  if (typeof command !== 'string' || command.length > 500) throw new Error('Enter a command of up to 500 characters.');
  const sceneMatch = command.trim().match(/^(?:activate|recall|run|load)\s+(?:preset\s+|scene\s+)?(.+?)\s*[.!]?$/i);
  if (sceneMatch) {
    const scene = resolve(sceneMatch[1], state.scenes, 'a preset');
    const routes = scene.routes.flatMap(r => routePlan(state, r.sourceId, [r.targetId]).routes);
    if (!routes.length) throw new Error('That preset has no routes.');
    return { title: scene.name, routes };
  }
  const match = command.trim().match(/^(?:please\s+)?(?:show|put|play|display|switch|route|send)\s+(.+?)\s+(?:on|to)\s+(.+?)\s*[.!]?$/i);
  if (!match) throw new Error('Try “Show TX-1 on RX-5”, “Show TX-1 on all screens”, or “Run opening preset”.');
  const source = resolve(match[1], state.devices.filter(d => d.kind === 'source'), 'a source');
  const destination = normalize(match[2]).replace(/^the /, '');
  let targets;
  if (/^(all|every)( the)? (screens?|tvs?|displays?)$/.test(destination) || destination === 'everywhere') targets = state.devices.filter(d => d.kind === 'screen');
  else {
    const group = state.groups.filter(g => normalize(g.name) === destination);
    const screens = state.devices.filter(d => d.kind === 'screen');
    if (group.length && screens.some(d => [d.name, ...d.aliases].some(n => normalize(n) === destination))) throw new Error('That name matches a group and a screen. Ask an administrator to make it unique.');
    targets = group.length === 1 ? screens.filter(d => group[0].deviceIds.includes(d.id)) : [resolve(match[2], screens, 'a screen or group')];
  }
  return routePlan(state, source.id, targets.map(d => d.id));
}
