// PandaMaps · site de rastreamento ao vivo
// Recebe pacotes JSON pelo MQTT público (WebSocket) no tópico pandamaps/trip/<tripId>
// e desenha carro, rota, destino, ETA e status no mapa escuro.

import { createCarMarker, createDestinationMarker } from './car.js';
import { startDemo } from './demo.js';
import { MAP_STYLE } from './map-style.js';

const $ = (id) => document.getElementById(id);
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;
const norm360 = (deg) => ((deg % 360) + 360) % 360;
const shortDelta = (from, to) => ((to - from + 540) % 360) - 180;

function setText(el, text) {
  if (el && el.textContent !== text) el.textContent = text;
}

// ---------------------------------------------------------------------------
// Parâmetros do link
// ---------------------------------------------------------------------------
const params = new URLSearchParams(window.location.search);
const rawTrip = (params.get('t') || '').trim();
const tripId = /^[A-Za-z0-9_-]{1,64}$/.test(rawTrip) ? rawTrip : '';
const tripInvalid = rawTrip.length > 0 && !tripId;
const demoMode = params.get('demo') === '1' || params.get('demo') === 'true';

const DEFAULT_BROKER = 'wss://broker.emqx.io:8084/mqtt';
let brokerUrl = (params.get('broker') || '').trim();
if (!/^wss?:\/\/\S+$/i.test(brokerUrl)) brokerUrl = DEFAULT_BROKER;

const TOPIC = `pandamaps/trip/${tripId}`;
const STALE_MS = 15000;
const TZ = 'America/Sao_Paulo';
const EMPTY_FC = { type: 'FeatureCollection', features: [] };
const DEFAULT_CENTER = [-46.6333, -23.5505]; // São Paulo

const els = {
  map: $('map'),
  liveBadge: $('liveBadge'),
  liveText: $('liveText'),
  stack: $('stack'),
  destCard: $('destCard'),
  destName: $('destName'),
  etaCard: $('etaCard'),
  etaMin: $('etaMin'),
  etaClock: $('etaClock'),
  distVal: $('distVal'),
  speedVal: $('speedVal'),
  waiting: $('waiting'),
  waitTitle: $('waitTitle'),
  waitMsg: $('waitMsg'),
  waitHint: $('waitHint'),
  waitStatus: $('waitStatus'),
  waitStatusText: $('waitStatusText'),
  bottomDock: $('bottomDock'),
  dockNote: $('dockNote'),
  dockNoteText: $('dockNoteText'),
  recenterBtn: $('recenterBtn'),
  fullscreenBtn: $('fullscreenBtn'),
  statusCard: $('statusCard'),
  statusTitle: $('statusTitle'),
  statusSub: $('statusSub'),
  progress: $('progress'),
  progressFill: $('progressFill'),
  accuracyTxt: $('accuracyTxt'),
  updatedTxt: $('updatedTxt'),
};

// ---------------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------------
const state = {
  hasFix: false,
  hasEta: false,
  hasSpeed: false,
  etaSeconds: null,
  etaAt: 0,
  remaining: null,
  maxRemaining: null,
  accuracy: null,
  arrived: false,
  stale: false,
  lastFixAt: 0,
  lastApplyAt: 0,
  lastFix: null,
  dest: null,
  destKey: '',
  route: [],
  routeDirty: false,
  routeHead: null,
  lastRoutePaint: 0,
  motion: null,
  rendered: { lat: 0, lon: 0, heading: 0, speed: 0 },
  follow: true,
  flyPending: false,
  conn: demoMode ? 'demo' : tripId ? 'connecting' : 'idle',
  everOnline: false,
  reconnectAttempts: 0,
  sessionStart: performance.now(),
  bootAt: performance.now(),
  statusKey: '',
};

// ---------------------------------------------------------------------------
// Formatação (pt-BR, fuso de Brasília)
// ---------------------------------------------------------------------------
const timeFmt = new Intl.DateTimeFormat('pt-BR', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: TZ,
});

function formatClock(ms) {
  return timeFmt.format(new Date(ms));
}

function formatMinutes(sec) {
  const totalMin = Math.ceil(Math.max(0, sec) / 60);
  if (totalMin < 1) return '< 1 min';
  if (totalMin < 60) return `${totalMin} min`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m ? `${h} h ${String(m).padStart(2, '0')} min` : `${h} h`;
}

function formatDistance(m) {
  if (m == null) return '—';
  if (m < 1000) return `${Math.max(0, Math.round(m))} m`;
  return `${(m / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
}

function formatElapsed(sec) {
  if (sec < 60) return `${Math.floor(sec)} s`;
  return `${Math.floor(sec / 60)} min`;
}

// ---------------------------------------------------------------------------
// Utilidades de dados
// ---------------------------------------------------------------------------
function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function validLatLon(lat, lon) {
  return lat != null && lon != null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);
}

function sanitizeRoute(route) {
  const out = [];
  if (!Array.isArray(route)) return out;
  const limit = 5000;
  for (const p of route) {
    if (out.length >= limit) break;
    let lat = null;
    let lon = null;
    if (Array.isArray(p)) {
      lat = num(p[0]);
      lon = num(p[1]);
    } else if (p && typeof p === 'object') {
      lat = num(p.lat);
      lon = num(p.lon);
    }
    if (!validLatLon(lat, lon)) continue;
    const last = out[out.length - 1];
    if (last && Math.abs(last[0] - lat) < 1e-7 && Math.abs(last[1] - lon) < 1e-7) continue;
    out.push([lat, lon]);
  }
  return out;
}

function bearingBetween(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const p1 = lat1 * rad;
  const p2 = lat2 * rad;
  const dl = (lon2 - lon1) * rad;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  if (Math.abs(x) < 1e-12 && Math.abs(y) < 1e-12) return null;
  return norm360((Math.atan2(y, x) * 180) / Math.PI);
}

// ---------------------------------------------------------------------------
// Mapa
// ---------------------------------------------------------------------------
let map = null;
let mapReady = false;
let routeSource = null;
let carMarker = null;
let carEl = null;
let rotorEl = null;
let carAdded = false;
let destMarker = null;
let destAdded = false;

if (window.maplibregl) {
  map = new maplibregl.Map({
    container: els.map,
    style: MAP_STYLE,
    center: DEFAULT_CENTER,
    zoom: 12.4,
    pitch: reduceMotion ? 0 : 30,
    bearing: -14,
    minZoom: 3,
    maxZoom: 18.5,
    maxPitch: 58,
    attributionControl: false,
    antialias: true,
    fadeDuration: 180,
    dragRotate: true,
    pitchWithRotate: true,
    touchPitch: true,
    renderWorldCopies: false,
  });
  map.getCanvas().setAttribute('aria-label', 'Mapa do trajeto ao vivo');

  carEl = createCarMarker();
  rotorEl = carEl.querySelector('.car-rotor');
  carMarker = new maplibregl.Marker({ element: carEl, anchor: 'center' });
  destMarker = new maplibregl.Marker({ element: createDestinationMarker(), anchor: 'bottom' });

  map.on('load', () => {
    mapReady = true;
    map.addSource('pm-route', { type: 'geojson', lineMetrics: true, data: EMPTY_FC });
    map.addLayer({
      id: 'pm-route-glow',
      type: 'line',
      source: 'pm-route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#1FD9F2',
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 14, 14, 26, 17, 38],
        'line-blur': ['interpolate', ['linear'], ['zoom'], 10, 10, 15, 18],
        'line-opacity': 0.32,
      },
    });
    map.addLayer({
      id: 'pm-route-casing',
      type: 'line',
      source: 'pm-route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#041C2A',
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 6, 14, 11, 17, 17],
        'line-opacity': 0.92,
      },
    });
    map.addLayer({
      id: 'pm-route-line',
      type: 'line',
      source: 'pm-route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-gradient': [
          'interpolate', ['linear'], ['line-progress'],
          0, '#3AF2E0',
          0.45, '#22D3F5',
          1, '#3B8CFF',
        ],
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3.4, 14, 6.2, 17, 9.5],
      },
    });
    routeSource = map.getSource('pm-route');
    state.routeDirty = true;
    if (state.hasFix) paintRoute();
    applyPadding();
  });

  // Arrastar ou girar com o dedo/mouse solta a câmera do carro.
  map.on('dragstart', (e) => {
    if (e && e.originalEvent) setFollow(false);
  });
  map.on('rotatestart', (e) => {
    if (e && e.originalEvent) setFollow(false);
  });
}

// Layout em duas colunas: desktop e celular deitado (mesma regra do CSS).
function isSideLayout() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  return w >= 900 || (w > h && h <= 560 && w >= 560);
}

function computePadding() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (!state.hasFix) return { top: 0, bottom: 0, left: 0, right: 0 };
  if (isSideLayout()) {
    if (w >= 900) {
      return {
        top: Math.round(Math.min(110, h * 0.14)),
        bottom: Math.round(Math.min(120, h * 0.16)),
        left: Math.round(Math.min(450, w * 0.34)),
        right: 48,
      };
    }
    return { top: 20, bottom: 20, left: Math.round(Math.min(400, w * 0.45)), right: 20 };
  }
  const stackBottom = els.stack.getBoundingClientRect().bottom;
  const dockTop = els.bottomDock.getBoundingClientRect().top;
  let top = clamp(stackBottom + 4, 0, h * 0.44);
  let bottom = clamp(h - dockTop + 4, 0, h * 0.44);
  const maxSum = h * 0.64;
  if (top + bottom > maxSum) {
    const k = maxSum / (top + bottom);
    top *= k;
    bottom *= k;
  }
  return { top: Math.round(top), bottom: Math.round(bottom), left: 0, right: 0 };
}

function applyPadding() {
  if (!map || !state.hasFix) return;
  try {
    map.setPadding(computePadding());
  } catch (err) {
    console.warn('Não foi possível ajustar a margem do mapa:', err);
  }
}

// ---------------------------------------------------------------------------
// Marcadores e rota
// ---------------------------------------------------------------------------
function updateDestUi() {
  if (els.destName.textContent !== ((state.dest && state.dest.name) || 'Destino')) {
    els.destName.textContent = (state.dest && state.dest.name) || 'Destino';
  }
  if (!destMarker || !state.dest) return;
  if (state.dest.lat == null || state.dest.lon == null) return;
  const key = `${state.dest.lat.toFixed(6)},${state.dest.lon.toFixed(6)}`;
  if (!destAdded) {
    destMarker.setLngLat([state.dest.lon, state.dest.lat]).addTo(map);
    destAdded = true;
    state.destKey = key;
    destMarker.getElement()?.setAttribute('aria-label', `Destino: ${state.dest.name || 'Destino'}`);
  } else if (key !== state.destKey) {
    destMarker.setLngLat([state.dest.lon, state.dest.lat]);
    state.destKey = key;
  }
}

function paintRoute() {
  if (!mapReady || !routeSource) return;
  const r = state.rendered;
  const coords = [];
  if (state.route.length >= 2) {
    coords.push([r.lon, r.lat]);
    for (const p of state.route) {
      const last = coords[coords.length - 1];
      if (Math.abs(last[0] - p[1]) < 1e-7 && Math.abs(last[1] - p[0]) < 1e-7) continue;
      coords.push([p[1], p[0]]);
    }
  }
  routeSource.setData(
    coords.length >= 2
      ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } }
      : EMPTY_FC
  );
  state.routeDirty = false;
  state.routeHead = [r.lat, r.lon];
}

// ---------------------------------------------------------------------------
// Câmera
// ---------------------------------------------------------------------------
function setFollow(on) {
  if (state.follow === on) return;
  state.follow = on;
  els.recenterBtn.classList.toggle('is-highlight', !on);
  els.recenterBtn.setAttribute('aria-pressed', String(on));
}

function flyToFirstFix() {
  if (!map) return;
  const r = state.rendered;
  state.flyPending = true;
  const flyStart = performance.now();
  map.flyTo({
    center: [r.lon, r.lat],
    zoom: Math.max(map.getZoom(), 14.9),
    pitch: reduceMotion ? 0 : 46,
    bearing: reduceMotion ? 0 : r.heading,
    duration: reduceMotion ? 0 : 2400,
    essential: true,
  });
  map.once('moveend', () => {
    if (performance.now() - flyStart > 400) state.flyPending = false;
  });
  window.setTimeout(() => { state.flyPending = false; }, reduceMotion ? 120 : 3000);
}

function recenter() {
  if (!map || !state.hasFix) return;
  setFollow(true);
  const r = state.rendered;
  state.flyPending = true;
  const start = performance.now();
  map.easeTo({
    center: [r.lon, r.lat],
    zoom: Math.max(map.getZoom(), 15),
    pitch: reduceMotion ? 0 : Math.max(map.getPitch(), 40),
    bearing: reduceMotion ? 0 : r.heading,
    duration: reduceMotion ? 0 : 700,
    essential: true,
  });
  map.once('moveend', () => {
    if (performance.now() - start > 250) state.flyPending = false;
  });
  window.setTimeout(() => { state.flyPending = false; }, 1200);
}

// ---------------------------------------------------------------------------
// Tela cheia (com alternativa para navegadores sem Fullscreen API, ex.: iPhone)
// ---------------------------------------------------------------------------
const canNativeFullscreen =
  typeof document.documentElement.requestFullscreen === 'function' &&
  document.fullscreenEnabled !== false;

function isFullscreenOn() {
  return canNativeFullscreen ? !!document.fullscreenElement : document.body.classList.contains('is-immersive');
}

function syncFullscreenUi() {
  const on = isFullscreenOn();
  els.fullscreenBtn.setAttribute('aria-pressed', String(on));
  els.fullscreenBtn.setAttribute('aria-label', on ? 'Sair da tela cheia' : 'Tela cheia');
  els.fullscreenBtn.title = on ? 'Sair da tela cheia' : 'Tela cheia';
  els.fullscreenBtn.classList.toggle('is-on', on);
  requestAnimationFrame(applyPadding);
}

function toggleImmersive() {
  document.body.classList.toggle('is-immersive');
  syncFullscreenUi();
  window.setTimeout(applyPadding, 360);
}

function toggleFullscreen() {
  if (canNativeFullscreen) {
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    } else {
      document.documentElement.requestFullscreen().catch(() => toggleImmersive());
    }
  } else {
    toggleImmersive();
  }
}

document.addEventListener('fullscreenchange', syncFullscreenUi);

els.recenterBtn.setAttribute('aria-pressed', 'true');
els.recenterBtn.addEventListener('click', recenter);
els.fullscreenBtn.addEventListener('click', toggleFullscreen);

// ---------------------------------------------------------------------------
// Interface: selo ao vivo, painel de espera e nota de conexão
// ---------------------------------------------------------------------------
function updateLiveUi() {
  const { hasFix, stale, conn } = state;
  let badgeState;
  let badgeText;

  if (demoMode || hasFix) {
    badgeState = stale ? 'stale' : 'live';
    badgeText = stale ? 'SEM SINAL' : 'AO VIVO';
  } else if (!tripId) {
    badgeState = 'idle';
    badgeText = 'AGUARDANDO';
  } else if (conn === 'online') {
    badgeState = 'waiting';
    badgeText = 'AGUARDANDO';
  } else if (conn === 'offline') {
    badgeState = 'offline';
    badgeText = 'SEM CONEXÃO';
  } else {
    badgeState = 'connecting';
    badgeText = 'CONECTANDO';
  }
  if (els.liveBadge.dataset.state !== badgeState) els.liveBadge.dataset.state = badgeState;
  setText(els.liveText, badgeText);

  if (!hasFix) {
    let st;
    let text;
    if (!tripId) {
      st = 'idle';
      text = tripInvalid ? 'O link do trajeto parece inválido.' : 'Nenhum trajeto no link.';
    } else if (conn === 'online') {
      st = 'online';
      text = state.reconnectAttempts > 0
        ? 'Reconectado. Aguardando o primeiro sinal do motorista…'
        : 'Conectado. Aguardando o primeiro sinal do motorista…';
    } else if (conn === 'offline') {
      st = 'offline';
      text = 'Sem conexão com o servidor. Tentando reconectar…';
    } else {
      st = 'connecting';
      text = state.reconnectAttempts > 0
        ? `Reconectando ao servidor… (tentativa ${state.reconnectAttempts + 1})`
        : 'Conectando ao servidor…';
    }
    if (els.waitStatus.dataset.state !== st) els.waitStatus.dataset.state = st;
    setText(els.waitStatusText, text);
  } else {
    if (demoMode) {
      els.dockNote.hidden = false;
      els.dockNote.dataset.kind = 'demo';
      setText(els.dockNoteText, 'Modo demonstração');
    } else if (conn !== 'online' && (state.everOnline || performance.now() - state.sessionStart > 6000)) {
      els.dockNote.hidden = false;
      els.dockNote.dataset.kind = 'warn';
      setText(
        els.dockNoteText,
        navigator.onLine === false ? 'Sem internet. Reconectando…' : 'Reconectando ao servidor…'
      );
    } else if (!els.dockNote.hidden) {
      els.dockNote.hidden = true;
    }
  }
}

// ---------------------------------------------------------------------------
// Recebimento de posições
// ---------------------------------------------------------------------------
function onFirstFix() {
  if (!map) return;
  state.hasFix = true;
  state.follow = true;
  els.recenterBtn.classList.remove('is-highlight');

  els.waiting.classList.add('is-hidden');
  els.waiting.setAttribute('aria-hidden', 'true');
  els.destCard.hidden = false;
  els.etaCard.hidden = false;
  els.bottomDock.hidden = false;

  const r = state.rendered;
  if (!carAdded) {
    carMarker.setLngLat([r.lon, r.lat]).addTo(map);
    carAdded = true;
  }

  applyPadding();
  flyToFirstFix();
  updateLiveUi();
  updateDestUi();
}

function applyFix(fix, source) {
  const now = performance.now();
  const hadFix = state.hasFix;
  const lat = fix.lat;
  const lon = fix.lon;

  let heading = num(fix.heading);
  if (heading == null) {
    heading = hadFix && state.lastFix
      ? bearingBetween(state.lastFix.lat, state.lastFix.lon, lat, lon) ?? state.rendered.heading
      : 0;
  }
  heading = norm360(heading);
  const speedRaw = num(fix.speedKmh);
  const speed = speedRaw == null ? 0 : Math.max(0, speedRaw);
  state.hasSpeed = speedRaw != null;

  // Rota: guarda sempre a última lista não-vazia (válida).
  if (Array.isArray(fix.route)) {
    const pts = sanitizeRoute(fix.route);
    if (pts.length >= 2) {
      state.route = pts;
      state.routeDirty = true;
    }
  }

  // Destino: coordenadas e nome.
  const dLat = num(fix.destLat);
  const dLon = num(fix.destLon);
  const name = typeof fix.destName === 'string' ? fix.destName.trim().slice(0, 160) : '';
  if (validLatLon(dLat, dLon)) {
    state.dest = { lat: dLat, lon: dLon, name: name || (state.dest && state.dest.name) || 'Destino' };
  } else if (name) {
    if (!state.dest) state.dest = { lat: null, lon: null, name };
    else state.dest.name = name;
  }

  // ETA, distância restante, precisão.
  const eta = num(fix.etaSeconds);
  if (eta != null && eta >= 0) {
    state.etaSeconds = eta;
    state.etaAt = now;
    state.hasEta = true;
  }
  const rem = num(fix.remainingMeters);
  if (rem != null && rem >= 0) {
    state.remaining = rem;
    state.maxRemaining = state.maxRemaining == null ? rem : Math.max(state.maxRemaining, rem);
  }
  const acc = num(fix.accuracy);
  if (acc != null && acc >= 0 && acc < 100000) state.accuracy = acc;

  state.arrived =
    fix.arrived === true ||
    (state.remaining != null && state.remaining <= 5 && speed < 1.5 && state.hasEta && state.etaSeconds <= 5);

  state.lastFixAt = now;
  const wasStale = state.stale;
  state.stale = false;

  // Movimento suave entre a posição atual (interpolada) e a nova.
  if (!hadFix) {
    state.rendered = { lat, lon, heading, speed };
    state.motion = null;
    state.lastApplyAt = now;
  } else {
    const gap = now - state.lastApplyAt;
    const dur = reduceMotion ? 0 : clamp(gap * 1.02, 650, 4200);
    state.motion = {
      from: { ...state.rendered },
      dh: shortDelta(state.rendered.heading, heading),
      toLat: lat,
      toLon: lon,
      toSpeed: speed,
      start: now,
      dur,
    };
    state.lastApplyAt = now;
  }
  state.lastFix = { lat, lon, heading, speed };

  if (!hadFix) {
    onFirstFix();
  } else if (wasStale) {
    updateLiveUi();
  }

  updateDestUi();
  renderTexts();
}

// ---------------------------------------------------------------------------
// Textos (ETA, distância, velocidade, status)
// ---------------------------------------------------------------------------
function renderTexts() {
  if (!state.hasFix) return;
  const now = performance.now();
  const arrived = state.arrived;
  const stale = state.stale;

  // ETA: entre mensagens o relógio anda sozinho; sem sinal, congela a última previsão.
  let remainSec = null;
  if (arrived) remainSec = 0;
  else if (state.etaSeconds != null) {
    remainSec = stale ? state.etaSeconds : Math.max(0, state.etaSeconds - (now - state.etaAt) / 1000);
  }

  if (arrived) {
    setText(els.etaClock, 'Agora');
    setText(els.etaMin, 'No destino');
  } else if (remainSec != null) {
    setText(els.etaClock, formatClock(Date.now() + remainSec * 1000));
    setText(els.etaMin, formatMinutes(remainSec));
  } else {
    setText(els.etaClock, '--:--');
    setText(els.etaMin, '— min');
  }
  els.etaCard.classList.toggle('is-stale', stale && !arrived);

  setText(els.distVal, state.remaining == null ? '—' : formatDistance(arrived ? 0 : state.remaining));
  setText(els.speedVal, state.hasSpeed ? String(arrived ? 0 : Math.round(state.rendered.speed)) : '—');

  const since = Math.max(0, (now - state.lastFixAt) / 1000);
  let statusKey;
  let title;
  let sub;
  if (arrived) {
    statusKey = 'arrived';
    title = 'No destino';
    sub = 'Trajeto concluído';
  } else if (stale) {
    statusKey = 'stale';
    title = 'Sem sinal do motorista';
    sub = `Última posição há ${formatElapsed(since)}`;
  } else {
    statusKey = 'live';
    title = 'A caminho';
    sub = since < 2.2 ? 'Atualizado agora' : `Atualizado há ${formatElapsed(since)}`;
  }
  if (state.statusKey !== statusKey) {
    state.statusKey = statusKey;
    els.statusCard.dataset.state = statusKey;
    setText(els.statusTitle, title);
  }
  setText(els.statusSub, sub);
  setText(els.accuracyTxt, state.accuracy == null ? 'GPS —' : `Precisão do GPS ±${Math.max(1, Math.round(state.accuracy))} m`);

  // Barra de progresso: usa a maior distância restante já vista como referência.
  let pct = 0;
  if (arrived) pct = 100;
  else if (state.remaining != null && state.maxRemaining > 0) {
    pct = clamp((1 - state.remaining / state.maxRemaining) * 100, 0, 100);
  }
  els.progressFill.style.width = `${pct.toFixed(1)}%`;
  els.progress.setAttribute('aria-valuenow', String(Math.round(pct)));
}

// Relógio da interface: atualiza textos, detecta falta de sinal.
window.setInterval(() => {
  if (!state.hasFix) {
    updateLiveUi();
    return;
  }
  const now = performance.now();
  if (!demoMode && !state.stale && now - state.lastFixAt > STALE_MS) {
    state.stale = true;
  }
  renderTexts();
  updateLiveUi();
}, 250);

// ---------------------------------------------------------------------------
// Loop de animação: interpolação do carro, câmera e início da rota
// ---------------------------------------------------------------------------
let lastFrame = performance.now();

function frame(now) {
  const dt = Math.min(64, Math.max(0, now - lastFrame));
  lastFrame = now;

  // Deriva suave do mapa enquanto espera o primeiro sinal.
  if (map && !state.hasFix && !reduceMotion && !document.hidden) {
    if (state.driftReady === undefined) state.driftReady = false;
    if (state.driftTimer === undefined) state.driftTimer = 0;
    if (mapReady) state.driftReady = true;
    if (state.driftReady && now - state.driftTimer > 60) {
      state.driftTimer = now;
      const t = (now - state.bootAt) / 1000;
      map.setBearing(-14 + Math.sin(t / 8) * 5);
    }
  }

  if (state.hasFix && map) {
    const r = state.rendered;
    const m = state.motion;
    if (m) {
      const raw = m.dur <= 0 ? 1 : (now - m.start) / m.dur;
      const t = clamp(raw, 0, 1);
      r.lat = lerp(m.from.lat, m.toLat, t);
      r.lon = lerp(m.from.lon, m.toLon, t);
      r.heading = m.from.heading + m.dh * t;
      r.speed = lerp(m.from.speed, m.toSpeed, t);
      if (raw >= 1) {
        r.lat = m.toLat;
        r.lon = m.toLon;
        r.speed = m.toSpeed;
        r.heading = norm360(m.from.heading + m.dh);
        state.motion = null;
      }
    }

    if (carAdded) {
      carMarker.setLngLat([r.lon, r.lat]);
      // O carro é um elemento HTML: o ângulo na tela desconta a rotação do mapa.
      const screenHeading = r.heading - map.getBearing();
      rotorEl.style.transform = `rotate(${screenHeading.toFixed(2)}deg)`;
    }

    // A linha da rota acompanha a posição interpolada do carro.
    if (mapReady && now - state.lastRoutePaint > 140) {
      const h = state.routeHead;
      if (state.routeDirty || !h || Math.abs(h[0] - r.lat) > 3e-6 || Math.abs(h[1] - r.lon) > 3e-6) {
        state.lastRoutePaint = now;
        paintRoute();
      }
    }

    // Câmera seguindo o carro com suavização exponencial.
    if (state.follow && !state.flyPending) {
      if (reduceMotion) {
        map.jumpTo({ center: [r.lon, r.lat], bearing: r.heading });
      } else {
        const c = map.getCenter();
        const k = 1 - Math.exp(-dt / 420);
        const kb = 1 - Math.exp(-dt / 950);
        const lng = c.lng + (r.lon - c.lng) * k;
        const lat = c.lat + (r.lat - c.lat) * k;
        const bearing = map.getBearing() + shortDelta(map.getBearing(), r.heading) * kb;
        map.jumpTo({ center: [lng, lat], bearing });
      }
    }
  }

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

window.addEventListener('resize', () => {
  requestAnimationFrame(applyPadding);
});
window.visualViewport?.addEventListener('resize', () => {
  requestAnimationFrame(applyPadding);
});

// ---------------------------------------------------------------------------
// MQTT
// ---------------------------------------------------------------------------
let mqttClient = null;

function handlePayload(payload) {
  let raw = '';
  try {
    raw = payload.toString('utf8');
  } catch (err) {
    raw = String(payload);
  }
  if (!raw || raw.length > 300000) return;
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch (err) {
    return;
  }
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;
  if (msg.v != null && Number(msg.v) !== 1) return;
  if (msg.tripId != null && String(msg.tripId) !== tripId) return;
  const lat = num(msg.lat);
  const lon = num(msg.lon);
  if (!validLatLon(lat, lon)) return;
  applyFix({ ...msg, lat, lon }, 'mqtt');
}

function connectMqtt() {
  if (!window.mqtt || typeof window.mqtt.connect !== 'function') {
    state.conn = 'offline';
    updateLiveUi();
    return;
  }
  state.conn = 'connecting';
  updateLiveUi();

  let client;
  try {
    client = window.mqtt.connect(brokerUrl, {
      clientId: `pandamaps-web-${Math.random().toString(16).slice(2, 10)}`,
      clean: true,
      keepalive: 30,
      reconnectPeriod: 3000,
      connectTimeout: 8000,
      protocolVersion: 4,
      resubscribe: true,
    });
  } catch (err) {
    console.warn('Falha ao iniciar a conexão MQTT:', err);
    state.conn = 'offline';
    updateLiveUi();
    return;
  }
  mqttClient = client;

  client.on('connect', () => {
    state.conn = 'online';
    state.everOnline = true;
    updateLiveUi();
    client.subscribe(TOPIC, { qos: 0 }, (err) => {
      if (err) console.warn('Não foi possível assinar o tópico:', err);
    });
  });
  client.on('reconnect', () => {
    state.reconnectAttempts += 1;
    state.conn = 'connecting';
    updateLiveUi();
  });
  client.on('offline', () => {
    state.conn = 'offline';
    updateLiveUi();
  });
  client.on('close', () => {
    if (state.conn === 'online') {
      state.conn = 'offline';
      updateLiveUi();
    }
  });
  client.on('error', (err) => {
    console.warn('Erro de conexão MQTT:', err && err.message ? err.message : err);
    state.conn = 'offline';
    updateLiveUi();
  });
  client.on('message', (topic, payload) => {
    if (topic === TOPIC) handlePayload(payload);
  });

  window.addEventListener('online', () => {
    if (state.conn !== 'online' && !client.reconnecting) {
      try {
        client.reconnect();
      } catch (err) {
        /* o mqtt.js tenta de novo sozinho */
      }
    }
    updateLiveUi();
  });
  window.addEventListener('offline', () => {
    updateLiveUi();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.conn !== 'online' && client && !client.reconnecting) {
      try {
        client.reconnect();
      } catch (err) {
        /* o mqtt.js tenta de novo sozinho */
      }
    }
  });
}

// ---------------------------------------------------------------------------
// Inicialização
// ---------------------------------------------------------------------------
if (!window.maplibregl) {
  els.waiting.classList.remove('is-hidden');
  els.waitTitle.textContent = 'Mapa indisponível';
  els.waitHint.hidden = false;
  els.waitHint.textContent = 'Não foi possível carregar o mapa. Verifique a conexão e recarregue a página.';
  els.waitStatus.hidden = true;
  els.liveBadge.dataset.state = 'offline';
  setText(els.liveText, 'SEM CONEXÃO');
} else if (demoMode) {
  document.documentElement.classList.add('is-demo');
  setText(els.updatedTxt, 'Simulação local');
  els.waitHint.hidden = true;
  startDemo({ onFix: (fix) => applyFix(fix, 'demo') });
} else if (tripId) {
  setText(els.updatedTxt, 'Enviado pelo app');
  els.waitHint.hidden = true;
  els.etaCard.hidden = true;
  els.destCard.hidden = true;
  connectMqtt();
} else {
  setText(els.updatedTxt, 'Enviado pelo app');
  els.waitHint.hidden = false;
  els.waitHint.textContent = tripInvalid
    ? 'Confira se copiou o link inteiro enviado pelo motorista.'
    : 'Use o endereço completo enviado pelo motorista, com ?t=ID do trajeto.';
  els.waitStatus.dataset.state = 'idle';
  els.etaCard.hidden = true;
  els.destCard.hidden = true;
  setText(els.waitStatusText, tripInvalid ? 'Link de trajeto inválido.' : 'Nenhum trajeto no link.');
  updateLiveUi();
}

updateLiveUi();
