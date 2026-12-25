// Modo demonstração (?demo=1): simula o app Android publicando posição a cada ~0,85 s
// num trajeto real de Pinheiros até a Avenida Paulista, 1578, em São Paulo.
// Nada é enviado ao broker: os dados entram pelo mesmo caminho de um pacote MQTT.

import { DEMO_ROUTE } from './demo-route.js';

const ROUTE = DEMO_ROUTE;
const DEST_NAME = 'Avenida Paulista, 1578';
const DEST_LAT = ROUTE[ROUTE.length - 1][0];
const DEST_LON = ROUTE[ROUTE.length - 1][1];
const EARTH_RADIUS = 6371000;
const EXPECTED_AVG_KMH = 25.5; // velocidade média usada para estimar a chegada
const HOLD_AT_ARRIVAL_S = 5.5; // pausa no destino antes de recomeçar o demo
const TICK_MS = 850;

const rad = (d) => (d * Math.PI) / 180;

function haversine(a, b) {
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(s)));
}

function segmentBearing(a, b) {
  const p1 = rad(a[0]);
  const p2 = rad(b[0]);
  const dl = rad(b[1] - a[1]);
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function shortDelta(from, to) {
  return ((to - from + 540) % 360) - 180;
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round6 = (v) => Math.round(v * 1e6) / 1e6;

// Distância acumulada em cada vértice do trajeto.
const CUM = [0];
for (let i = 1; i < ROUTE.length; i++) {
  CUM[i] = CUM[i - 1] + haversine(ROUTE[i - 1], ROUTE[i]);
}
const TOTAL = CUM[CUM.length - 1];

function segmentAt(dist) {
  // Busca binária pelo segmento que contém a distância percorrida.
  let lo = 0;
  let hi = CUM.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (CUM[mid] <= dist) lo = mid;
    else hi = mid;
  }
  return lo;
}

function pointAt(dist) {
  const d = clamp(dist, 0, TOTAL);
  const i = Math.min(segmentAt(d), ROUTE.length - 2);
  const a = ROUTE[i];
  const b = ROUTE[i + 1];
  const len = CUM[i + 1] - CUM[i];
  const f = len > 0 ? clamp((d - CUM[i]) / len, 0, 1) : 0;
  return {
    seg: i,
    lat: a[0] + (b[0] - a[0]) * f,
    lon: a[1] + (b[1] - a[1]) * f,
    bearing: segmentBearing(a, b),
  };
}

function speedProfileKmh(t) {
  const v =
    27 +
    8.5 * Math.sin(t * 0.14 + 0.6) +
    4.5 * Math.sin(t * 0.37 + 1.1) +
    2.5 * Math.sin(t * 0.71);
  return clamp(v, 9, 46);
}

/**
 * Inicia a simulação. `onFix(fix)` recebe pacotes no mesmo formato do app Android.
 * Retorna uma função para encerrar.
 */
export function startDemo({ onFix }) {
  let dist = 0; // metros percorridos
  let simTime = 0; // segundos simulados
  let holdLeft = 0; // tempo restante parado no destino
  let arrived = false;
  let lastTick = performance.now();
  let heading = segmentBearing(ROUTE[0], ROUTE[1]);
  let timer = null;
  let stopped = false;

  function buildFix(pos, speedKmh, etaSeconds, remaining, isArrived) {
    const remainingRoute = [];
    if (!isArrived) {
      remainingRoute.push([round6(pos.lat), round6(pos.lon)]);
      for (let i = pos.seg + 1; i < ROUTE.length; i++) {
        remainingRoute.push([round6(ROUTE[i][0]), round6(ROUTE[i][1])]);
      }
    }
    return {
      v: 1,
      tripId: 'demo',
      lat: round6(pos.lat),
      lon: round6(pos.lon),
      heading: Math.round(heading * 10) / 10,
      speedKmh: Math.round(speedKmh * 10) / 10,
      accuracy: Math.round((6.4 + 1.3 * Math.sin(simTime * 0.45) + 0.4 * Math.sin(simTime * 1.9)) * 10) / 10,
      etaSeconds: Math.round(etaSeconds),
      remainingMeters: Math.round(remaining),
      destName: DEST_NAME,
      destLat: DEST_LAT,
      destLon: DEST_LON,
      route: remainingRoute,
      ts: Date.now(),
      arrived: isArrived,
    };
  }

  function tick() {
    if (stopped) return;
    const now = performance.now();
    let dt = (now - lastTick) / 1000;
    lastTick = now;
    dt = clamp(dt, 0.05, 2.4);

    // Pausa no destino.
    if (arrived) {
      holdLeft -= dt;
      if (holdLeft > 0) {
        onFix(buildFix(pointAt(TOTAL), 0, 0, 0, true));
        return;
      }
      // Recomeça o trajeto.
      dist = 0;
      simTime = 0;
      arrived = false;
      heading = segmentBearing(ROUTE[0], ROUTE[1]);
    }

    simTime += dt;
    const speedKmh = speedProfileKmh(simTime);
    dist = Math.min(TOTAL, dist + (speedKmh / 3.6) * dt);

    let pos = pointAt(dist);
    heading += shortDelta(heading, pos.bearing) * Math.min(1, dt * 4.2);

    const remaining = Math.max(0, TOTAL - dist);
    if (dist >= TOTAL - 0.5) {
      arrived = true;
      holdLeft = HOLD_AT_ARRIVAL_S;
      pos = pointAt(TOTAL);
      onFix(buildFix(pos, 0, 0, 0, true));
      return;
    }

    const etaSeconds = remaining / (EXPECTED_AVG_KMH / 3.6);
    onFix(buildFix(pos, speedKmh, etaSeconds, remaining, false));
  }

  // Primeiro pacote imediato para o mapa abrir já em movimento.
  tick();
  timer = window.setInterval(tick, TICK_MS);

  return function stop() {
    stopped = true;
    if (timer) window.clearInterval(timer);
  };
}
