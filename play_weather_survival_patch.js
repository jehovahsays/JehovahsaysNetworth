/**
 * JehovahsaysNetworth — play.html Weather Survival, Multi-Alert Hazards & Side Missions Module
 * Drop inside the existing <script type="module"> in play.html RIGHT BEFORE init();
 *
 * Includes fixes over the earlier draft:
 * 1. Connects to missions.html via ?mission=<id> URL param and localStorage ('mev_pending_mission').
 * 2. Writes completed missions to 'mev_mission_log_v1' (zero lat/lon, capped at 50 records).
 * 3. Lazily creates/hides flood water plane whenever flood/storm_surge alerts exist EVEN IF
 *    weatherMode is a higher-priority alert like 'tornado' or 'hurricane'.
 * 4. Self-contained cold breath particle ref (_survColdBreathParticles) to avoid undeclared globals.
 * 5. Zero third-party URLs, zero innerHTML with NWS alert text (textContent only).
 */
// ============================================================
// WEATHER SURVIVAL, MULTI-ALERT HAZARDS & SIDE MISSIONS SYSTEM
// ============================================================
const VALID_SIDE_MISSION_KINDS = new Set([
  'cold_rescue', 'heat_aid', 'surge_rescue', 'storm_evac',
  'blackout_gen', 'quake_triage', 'school_evac', 'hazmat_clear'
]);
const PENDING_MISSION_KEY = 'mev_pending_mission';
const MISSION_LOG_KEY = 'mev_mission_log_v1';

let activeWeatherAlerts = []; // [{ kind, event, severity, headline }]
let playerWarmth = 100;       // 0..100 (drops in cold/blizzard/wet)
let playerHydration = 100;    // 0..100 (drops in heatwave)
let playerAir = 100;          // 0..100 (drops in flood/surge/smoke)
let playerWetFactor = 0;      // 0..1 (rain, flood, surge)
let activeShelterInfo = { sheltered: false, warm: false, cool: false, stormSafe: false, surgeSafe: false, sealed: false, name: 'EXPOSED', kind: 'none', dist: Infinity };
let activeSideMission = null;
let pendingMissionOfferKind = null;
let lastAutoOfferKey = '';
let coldHpTimer = 0, heatHpTimer = 0, airHpTimer = 0;
let coldHealBuffer = 0;
let lightningStrikeHazard = null; // { x, z, timer, ring }
let lightningHazardCooldown = 5.5;
let quakeDebrisHazard = null;     // { x, z, timer, ring }
let quakeDebrisCooldown = 4.0;
let tornadoHitCooldown = 0;
let warmingCampfire = null;       // { mesh, flame, x, z, life }
let stormSurgeWaveHeight = 0;
let _survColdBreathParticles = null;
let _survFloodFallbackMesh = null;
let _autoStartQueuedMission = false;

const ALERT_SEVERITY_RANK = {
  tornado: 100,
  hurricane: 95,
  storm_surge: 90,
  earthquake: 85,
  flood: 80,
  thunderstorm: 75,
  blizzard: 70,
  cold: 60,
  heat: 55,
  smoke: 50,
  high_wind: 45,
  fog: 40
};

function sanitizeAlertText(str, maxLen = 140) {
  if (typeof str !== 'string') return '';
  return str.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function classifyNwsAlertEvent(evRaw) {
  const ev = (evRaw || '').toLowerCase();
  if (ev.includes('tornado') || ev.includes('funnel')) return 'tornado';
  if (ev.includes('hurricane') || ev.includes('tropical storm') || ev.includes('typhoon') || ev.includes('tropical depression')) return 'hurricane';
  if (ev.includes('storm surge') || ev.includes('coastal flood') || ev.includes('lakeshore flood') || ev.includes('tsunami') || ev.includes('high surf')) return 'storm_surge';
  if (ev.includes('flash flood') || ev.includes('flood')) return 'flood';
  if (ev.includes('severe thunderstorm') || ev.includes('thunderstorm') || ev.includes('lightning')) return 'thunderstorm';
  if (ev.includes('blizzard') || ev.includes('ice storm') || ev.includes('winter storm') || ev.includes('snow squall')) return 'blizzard';
  if (ev.includes('freeze') || ev.includes('frost') || ev.includes('wind chill') || ev.includes('cold') || ev.includes('winter weather') || ev.includes('freezing')) return 'cold';
  if (ev.includes('heat')) return 'heat';
  if (ev.includes('red flag') || ev.includes('fire weather') || ev.includes('smoke') || ev.includes('air quality') || ev.includes('dust') || ev.includes('ashfall')) return 'smoke';
  if (ev.includes('high wind') || ev.includes('wind advisory') || ev.includes('gale')) return 'high_wind';
  if (ev.includes('fog')) return 'fog';
  if (ev.includes('earthquake')) return 'earthquake';
  return '';
}

function getAlertKindsSet() {
  const set = new Set();
  activeWeatherAlerts.forEach(a => { if (a && a.kind) set.add(a.kind); });
  return set;
}

function hasAlertKind(kind) {
  return activeWeatherAlerts.some(a => a && a.kind === kind);
}

function recordCompletedMission(entry) {
  try {
    const raw = JSON.parse(localStorage.getItem(MISSION_LOG_KEY) || '[]');
    const log = Array.isArray(raw) ? raw : [];
    log.push({
      kind: sanitizeAlertText(entry.kind || '', 32),
      title: sanitizeAlertText(entry.title || '', 80),
      pts: Number.isFinite(entry.pts) ? entry.pts : 0,
      bonusDept: sanitizeAlertText(entry.bonusDept || '', 24),
      completedAt: Date.now()
    });
    localStorage.setItem(MISSION_LOG_KEY, JSON.stringify(log.slice(-50)));
  } catch (_e) {
    // Ignore storage quota errors
  }
}

function readQueuedMissionFromResource() {
  try {
    const params = new URLSearchParams(window.location.search);
    const paramKind = params.get('mission');
    if (paramKind && VALID_SIDE_MISSION_KINDS.has(paramKind)) {
      localStorage.removeItem(PENDING_MISSION_KEY);
      return paramKind;
    }
    const raw = localStorage.getItem(PENDING_MISSION_KEY);
    if (raw) {
      const obj = JSON.parse(raw);
      localStorage.removeItem(PENDING_MISSION_KEY);
      if (obj && typeof obj.kind === 'string' && VALID_SIDE_MISSION_KINDS.has(obj.kind)) {
        return obj.kind;
      }
    }
  } catch (_e) {
    // Ignore malformed query/storage state
  }
  return null;
}

function getActiveFloodMesh(shouldShow, isSurge) {
  if (typeof floodWaterMesh !== 'undefined' && floodWaterMesh) {
    if (shouldShow) floodWaterMesh.visible = true;
    return floodWaterMesh;
  }
  if (shouldShow && !_survFloodFallbackMesh && typeof scene !== 'undefined' && scene) {
    const geo = new THREE.PlaneGeometry(1600, 1600, 1, 1);
    const mat = new THREE.MeshPhongMaterial({
      color: isSurge ? 0x0c4a6e : 0x1d4e89,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide
    });
    _survFloodFallbackMesh = new THREE.Mesh(geo, mat);
    _survFloodFallbackMesh.rotation.x = -Math.PI / 2;
    _survFloodFallbackMesh.position.y = isSurge ? 2.45 : 1.45;
    scene.add(_survFloodFallbackMesh);
  }
  if (_survFloodFallbackMesh) {
    _survFloodFallbackMesh.visible = !!shouldShow;
  }
  return shouldShow ? _survFloodFallbackMesh : null;
}

function getEffectiveTempF() {
  const base = typeof currentTemperatureF === 'number' ? currentTemperatureF : 72;
  const app = typeof currentApparentF === 'number' ? currentApparentF : base;
  let chill = Math.min(base, app);
  if (weatherMode === 'blizzard') chill = Math.min(chill, 14);
  else if (weatherMode === 'snow') chill = Math.min(chill, 30);
  if (base <= 50 && currentWindSpeedKmh > 12) {
    chill -= Math.min(18, (currentWindSpeedKmh - 12) * 0.25);
  }
  return chill;
}

function getEffectiveHeatF() {
  const base = typeof currentTemperatureF === 'number' ? currentTemperatureF : 72;
  const app = typeof currentApparentF === 'number' ? currentApparentF : base;
  let heat = Math.max(base, app);
  if (weatherMode === 'heatwave') heat = Math.max(heat, 104);
  return heat;
}

function isVehicleEnclosed(v) {
  if (!v || !v.userData) return false;
  const nm = (v.userData.carName || '').toLowerCase();
  if (nm.includes('skateboard') || nm.includes('four wheeler') || nm.includes('dirt bike') || nm.includes('horse') || nm.includes('drone')) {
    return false;
  }
  return true;
}

function isVehicleHighClearance(v) {
  if (!v || !v.userData) return false;
  if (v.userData.isWater || v.userData.isSubmarine || v.userData.isHelicopter || v.userData.isFlying || v.userData.isRocket) return true;
  const nm = (v.userData.carName || '').toLowerCase();
  return nm.includes('fire') || nm.includes('ladder') || nm.includes('hazmat') || nm.includes('ambulance') ||
         nm.includes('clinic') || nm.includes('school bus') || nm.includes('mrap') || nm.includes('cargo') ||
         nm.includes('tank') || nm.includes('swat') || nm.includes('semi');
}

function isVehicleHeavyArmored(v) {
  if (!v || !v.userData) return false;
  const nm = (v.userData.carName || '').toLowerCase();
  return !!(v.userData.isTank || nm.includes('mrap') || nm.includes('swat') || nm.includes('armored') || nm.includes('hazmat'));
}

function isVehicleHazmatSealed(v) {
  if (!v || !v.userData) return false;
  const nm = (v.userData.carName || '').toLowerCase();
  return !!(v.userData.isSubmarine || v.userData.isRocket || nm.includes('hazmat') || nm.includes('ambulance') || nm.includes('clinic') || nm.includes('armored') || nm.includes('swat') || nm.includes('mrap'));
}

function collectAllShelters() {
  const list = [];
  list.push({ cx: -42, cz: -42, w: 14, d: 12, h: 7, type: 'police', name: 'Precinct / Jail Shelter' });
  if (Array.isArray(window.openWorldBuildings)) {
    window.openWorldBuildings.forEach(b => {
      const labelMap = { church: 'Church Shelter', store: 'Store (AC/Heat)', house: 'House Shelter', office: 'Office Lobby' };
      list.push({ cx: b.cx, cz: b.cz, w: b.w, d: b.d, h: b.h || 8, type: b.type || 'office', name: labelMap[b.type] || 'Building Shelter' });
    });
  }
  if (loadedOsmTiles && loadedOsmTiles.size > 0) {
    loadedOsmTiles.forEach(tile => {
      if (tile.safeZoneSpecs) {
        tile.safeZoneSpecs.forEach(sz => {
          list.push({ cx: sz.cx, cz: sz.cz, w: 24, d: 24, h: 12, type: sz.type, name: sz.name || sz.type.toUpperCase() });
        });
      }
      if (tile.bSpecs) {
        tile.bSpecs.forEach(b => {
          list.push({ cx: b.cx, cz: b.cz, w: b.w, d: b.d, h: b.bh || 8, type: b.type || 'office', name: b.type === 'church' ? 'Local Church' : b.type === 'store' ? 'Local Store' : b.type === 'house' ? 'Local House' : 'Local Building' });
        });
      }
    });
  }
  return list;
}

function findNearestShelter(pos, predicate = null) {
  const list = collectAllShelters();
  let best = null, bestDist = Infinity;
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (predicate && !predicate(s)) continue;
    const d = Math.hypot(pos.x - s.cx, pos.z - s.cz);
    if (d < bestDist) { bestDist = d; best = s; }
  }
  return best ? { ...best, dist: bestDist } : null;
}

function evaluateShelterStatus(pos) {
  const info = { sheltered: false, warm: false, cool: false, stormSafe: false, surgeSafe: false, sealed: false, name: 'EXPOSED', kind: 'none', dist: Infinity };
  if (!pos) return info;

  if (activeVehicle && pos.y > 120) {
    return { sheltered: true, warm: true, cool: true, stormSafe: true, surgeSafe: true, sealed: true, name: 'CABIN AIR', kind: 'vehicle', dist: 0 };
  }

  const shelters = collectAllShelters();
  const pad = 6.2;
  for (let i = 0; i < shelters.length; i++) {
    const s = shelters[i];
    const hw = s.w * 0.5 + (s.type === 'hospital' || s.type === 'fire_station' || s.type === 'police' ? 9.5 : pad);
    const hd = s.d * 0.5 + (s.type === 'hospital' || s.type === 'fire_station' || s.type === 'police' ? 9.5 : pad);
    const dx = Math.abs(pos.x - s.cx);
    const dz = Math.abs(pos.z - s.cz);
    if (dx <= hw && dz <= hd) {
      const sturdy = (s.type === 'church' || s.type === 'hospital' || s.type === 'police' || s.type === 'fire_station' || s.type === 'house' || s.type === 'office');
      const elevated = (s.type === 'hospital' || s.type === 'fire_station' || s.type === 'police' || s.type === 'office' || s.type === 'church');
      return { sheltered: true, warm: true, cool: true, stormSafe: sturdy, surgeSafe: elevated, sealed: true, name: s.name, kind: s.type, dist: Math.hypot(dx, dz) };
    }
  }

  if (warmingCampfire && Math.hypot(pos.x - warmingCampfire.x, pos.z - warmingCampfire.z) <= 11.5) {
    info.warm = true;
    info.sheltered = true;
    info.name = 'WARMING FLARE';
    info.kind = 'flare';
    info.dist = Math.hypot(pos.x - warmingCampfire.x, pos.z - warmingCampfire.z);
  }

  if (!activeVehicle && Array.isArray(drivableCars)) {
    for (let i = 0; i < drivableCars.length; i++) {
      const c = drivableCars[i];
      if (!c || !c.userData) continue;
      if (c.userData.department === 'EMS' || c.userData.department === 'FIRE') {
        const d = pos.distanceTo(c.position);
        if (d < 9.5) {
          info.warm = true;
          info.cool = true;
          info.sheltered = true;
          info.name = c.userData.department === 'EMS' ? 'EMS UNIT' : 'FIRE UNIT';
          info.kind = 'unit';
          info.dist = d;
          break;
        }
      }
    }
  }

  if (activeVehicle && isVehicleEnclosed(activeVehicle)) {
    info.sheltered = true;
    info.warm = true;
    info.cool = true;
    info.stormSafe = isVehicleHeavyArmored(activeVehicle);
    info.surgeSafe = isVehicleHighClearance(activeVehicle);
    info.sealed = isVehicleHazmatSealed(activeVehicle);
    info.name = activeVehicle.userData.carName ? 'IN CAB' : 'VEHICLE';
    info.kind = 'vehicle';
    info.dist = 0;
  }

  if (weatherMode === 'earthquake' || hasAlertKind('earthquake')) {
    let nearTallWall = false;
    for (let i = 0; i < shelters.length; i++) {
      const s = shelters[i];
      if (s.type !== 'office' && (s.h || 0) < 11) continue;
      const dist = Math.hypot(pos.x - s.cx, pos.z - s.cz);
      if (dist < Math.max(s.w, s.d) * 0.5 + 8.5) { nearTallWall = true; break; }
    }
    if (nearTallWall && !isVehicleHeavyArmored(activeVehicle)) {
      info.stormSafe = false;
      info.name = 'WALL DEBRIS RISK';
    } else if (!activeVehicle) {
      info.stormSafe = true;
      if (info.kind === 'none') info.name = 'OPEN SAFE ZONE';
    }
  }

  return info;
}

function initColdBreathParticles() {
  if (_survColdBreathParticles || !scene) return;
  const count = 28;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const life = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 0.35;
    pos[i * 3 + 1] = 2.6 + Math.random() * 0.6;
    pos[i * 3 + 2] = 0.65 + Math.random() * 0.9;
    life[i] = Math.random();
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color: 0xe0f2fe, size: 0.42, transparent: true, opacity: 0.55, depthWrite: false });
  _survColdBreathParticles = new THREE.Points(geo, mat);
  _survColdBreathParticles.userData.life = life;
  _survColdBreathParticles.visible = false;
  scene.add(_survColdBreathParticles);
}

function updateColdBreath(dt, pos, show) {
  if (!_survColdBreathParticles) return;
  _survColdBreathParticles.visible = !!show;
  if (!show || !pos) return;
  const fwdX = Math.sin(characterRotationY);
  const fwdZ = Math.cos(characterRotationY);
  _survColdBreathParticles.position.set(pos.x + fwdX * 0.55, pos.y + 2.55, pos.z + fwdZ * 0.55);
  const pArr = _survColdBreathParticles.geometry.attributes.position.array;
  const life = _survColdBreathParticles.userData.life;
  for (let i = 0; i < life.length; i++) {
    life[i] += dt * 1.1;
    if (life[i] >= 1) {
      life[i] = 0;
      pArr[i * 3] = (Math.random() - 0.5) * 0.25;
      pArr[i * 3 + 1] = 0;
      pArr[i * 3 + 2] = 0;
    } else {
      pArr[i * 3] += fwdX * dt * 1.1;
      pArr[i * 3 + 1] += dt * 0.65;
      pArr[i * 3 + 2] += fwdZ * dt * 1.1;
    }
  }
  _survColdBreathParticles.geometry.attributes.position.needsUpdate = true;
}

function deployWarmingFlare() {
  if (!model || !gameActive || isJailed) return;
  const p = activeVehicle ? activeVehicle.position : model.position;
  if (warmingCampfire && warmingCampfire.mesh) {
    scene.remove(warmingCampfire.mesh);
    warmingCampfire = null;
  }
  const grp = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.35, 0.25, 10), new THREE.MeshPhongMaterial({ color: 0x44403c }));
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.95, 2.2, 8), new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.9 }));
  flame.position.y = 1.15;
  const ring = new THREE.Mesh(new THREE.RingGeometry(10.5, 11.5, 32), new THREE.MeshBasicMaterial({ color: 0xfb923c, side: THREE.DoubleSide, transparent: true, opacity: 0.45 }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.14;
  const light = new THREE.PointLight(0xfb923c, 6, 26);
  light.position.y = 2.4;
  const lbl = createUsername('WARMING FLARE (SHELTER)', '#fdba74');
  lbl.position.y = 3.6;
  grp.add(base, flame, ring, light, lbl);
  grp.position.set(p.x + Math.sin(characterRotationY) * 2.8, Math.max(0, getTerrainHeight(p.x, p.z)), p.z + Math.cos(characterRotationY) * 2.8);
  scene.add(grp);
  warmingCampfire = { mesh: grp, flame, x: grp.position.x, z: grp.position.z, life: 90 };
  playTone(220, 440, 0.18, 'triangle', 0.08);
  showNotification('Warming Flare deployed! Stay within ring to recover warmth.');
}

function clearElementalHazardMeshes() {
  if (lightningStrikeHazard && lightningStrikeHazard.ring) {
    scene.remove(lightningStrikeHazard.ring);
    lightningStrikeHazard = null;
  }
  if (quakeDebrisHazard && quakeDebrisHazard.ring) {
    scene.remove(quakeDebrisHazard.ring);
    quakeDebrisHazard = null;
  }
}

function applyHazardDamage(amount, message, speechText = '') {
  if (!gameActive || isJailed || tourModeActive || judgeCutsceneActive) return;
  playerHealth = Math.max(0, playerHealth - amount);
  tankRecoilKick = Math.max(tankRecoilKick, 0.55);
  playTone(155, 65, 0.16, 'sawtooth', 0.09);
  if (message) showNotification(message);
  if (speechText) dispatchSpeak(speechText, false);
  if (playerHealth <= 0) triggerPlayerDeath();
}

function createMissionBeacon(colorHex, labelText, radius = 5.5) {
  const grp = new THREE.Group();
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(1.1, 2.0, 95, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.36, side: THREE.DoubleSide, depthWrite: false })
  );
  beam.position.y = 47.5;
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(radius - 0.8, radius, 28),
    new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.28;
  const lbl = createUsername(labelText, '#' + colorHex.toString(16).padStart(6, '0'));
  lbl.position.y = 12;
  grp.add(beam, ring, lbl);
  return grp;
}

function createStrandedNpcMesh(shirtHex = 0x38bdf8) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1.7, 0.65), new THREE.MeshPhongMaterial({ color: shirtHex }));
  body.position.y = 1.35;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.75, 0.75), new THREE.MeshPhongMaterial({ color: 0xfde68a }));
  head.position.y = 2.65;
  const waveRing = new THREE.Mesh(new THREE.RingGeometry(1.5, 2.0, 20), new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide }));
  waveRing.rotation.x = -Math.PI / 2;
  waveRing.position.y = 0.2;
  g.add(body, head, waveRing);
  return g;
}

function pickMissionPointNearPlayer(minDist = 45, maxDist = 135) {
  const p = activeVehicle ? activeVehicle.position : (model ? model.position : new THREE.Vector3(0, 0, 0));
  if (cachedStreetSegments.length > 0) {
    const cands = [];
    for (let i = 0; i < cachedStreetSegments.length; i++) {
      const seg = cachedStreetSegments[i];
      if (!seg.pts || !seg.pts.length) continue;
      const mp = seg.pts[Math.floor(seg.pts.length / 2)];
      const d = Math.hypot(mp.x - p.x, mp.z - p.z);
      if (d >= minDist && d <= maxDist) cands.push(mp);
    }
    if (cands.length > 0) {
      const pick = cands[Math.floor(Math.random() * cands.length)];
      return new THREE.Vector3(pick.x, Math.max(0, getTerrainHeight(pick.x, pick.z)), pick.z);
    }
  }
  const ang = Math.random() * Math.PI * 2;
  const dist = minDist + Math.random() * (maxDist - minDist);
  const x = p.x + Math.cos(ang) * dist;
  const z = p.z + Math.sin(ang) * dist;
  return new THREE.Vector3(x, Math.max(0, getTerrainHeight(x, z)), z);
}

function getWeatherMatchedMissionKind() {
  const alerts = getAlertKindsSet();
  if (weatherMode === 'storm_surge' || weatherMode === 'flood' || alerts.has('storm_surge') || alerts.has('flood')) return 'surge_rescue';
  if (weatherMode === 'tornado' || weatherMode === 'hurricane' || weatherMode === 'thunderstorm' || alerts.has('tornado') || alerts.has('hurricane') || alerts.has('thunderstorm')) return 'storm_evac';
  if (weatherMode === 'blizzard' || weatherMode === 'snow' || getEffectiveTempF() <= 40 || alerts.has('cold') || alerts.has('blizzard')) return 'cold_rescue';
  if (weatherMode === 'heatwave' || getEffectiveHeatF() >= 93 || alerts.has('heat')) return 'heat_aid';
  if (weatherMode === 'earthquake' || alerts.has('earthquake')) return 'quake_triage';
  if (weatherMode === 'smoke' || alerts.has('smoke')) return 'hazmat_clear';
  if (gridBlackoutActive || currentKpIndex >= 5.0) return 'blackout_gen';
  return 'school_evac';
}

function clearSideMission() {
  if (activeSideMission) {
    if (activeSideMission.targetMesh) scene.remove(activeSideMission.targetMesh);
    if (activeSideMission.npcMesh) scene.remove(activeSideMission.npcMesh);
    activeSideMission = null;
  }
  const hud = document.getElementById('active-mission-hud');
  if (hud && !pendingMissionOfferKind) hud.style.display = 'none';
}

function startWeatherSideMission(kindInput = null) {
  if (!model || !gameActive || isJailed) return;
  const kind = (kindInput && VALID_SIDE_MISSION_KINDS.has(kindInput)) ? kindInput : getWeatherMatchedMissionKind();
  clearSideMission();
  pendingMissionOfferKind = null;

  const pickupPos = pickMissionPointNearPlayer(45, 130);
  const specs = {
    cold_rescue: {
      title: 'COLD SNAP RESCUE',
      desc: 'Reach shivering hiker & escort to warm shelter.',
      color: 0x38bdf8, pickupLbl: 'SHIVERING CITIZEN', targetLbl: 'WARM SHELTER',
      stage: 'pickup', rewardPts: 65, rewardHp: 12, bonusDept: 'EMS',
      shelterFilter: s => (s.type === 'church' || s.type === 'house' || s.type === 'hospital' || s.type === 'fire_station' || s.type === 'police')
    },
    heat_aid: {
      title: 'HEATWAVE COOLING AID',
      desc: 'Rescue overheated citizen & deliver to AC shelter.',
      color: 0xf97316, pickupLbl: 'OVERHEATED CITIZEN', targetLbl: 'COOLING CENTER',
      stage: 'pickup', rewardPts: 60, rewardHp: 12, bonusDept: 'EMS',
      shelterFilter: s => (s.type === 'store' || s.type === 'hospital' || s.type === 'office' || s.type === 'church')
    },
    surge_rescue: {
      title: 'FLOOD / SURGE RESCUE',
      desc: 'Use Boat, Helicopter, or high truck to evacuate citizen.',
      color: 0x0ea5e9, pickupLbl: 'STRANDED IN WATER', targetLbl: 'HIGH SHELTER',
      stage: 'pickup', rewardPts: 85, rewardHp: 15, bonusDept: 'FIRE',
      shelterFilter: s => (s.type === 'hospital' || s.type === 'fire_station' || s.type === 'police' || s.type === 'office')
    },
    storm_evac: {
      title: 'SEVERE STORM EVAC',
      desc: 'Evacuate citizen to sturdy storm shelter before impact.',
      color: 0x818cf8, pickupLbl: 'EVAC CITIZEN', targetLbl: 'STORM SHELTER',
      stage: 'pickup', rewardPts: 75, rewardHp: 12, bonusDept: 'FIRE',
      shelterFilter: s => (s.type === 'church' || s.type === 'police' || s.type === 'hospital' || s.type === 'fire_station')
    },
    blackout_gen: {
      title: 'GRID BLACKOUT RESTORE',
      desc: 'Hold at dark shelter sector to bring backup power online.',
      color: 0xfacc15, pickupLbl: 'GENERATOR NODE', targetLbl: 'POWER ONLINE',
      stage: 'contain', holdSec: 4.0, rewardPts: 70, rewardHp: 10, bonusDept: 'MILITARY',
      shelterFilter: s => (s.type === 'fire_station' || s.type === 'hospital' || s.type === 'police')
    },
    quake_triage: {
      title: 'EARTHQUAKE TRIAGE',
      desc: 'Pick up injured citizen away from falling walls -> Hospital/Safe.',
      color: 0xf59e0b, pickupLbl: 'INJURED CITIZEN', targetLbl: 'SAFE TRIAGE',
      stage: 'pickup', rewardPts: 75, rewardHp: 15, bonusDept: 'EMS',
      shelterFilter: s => (s.type === 'hospital' || s.type === 'police' || s.type === 'fire_station')
    },
    school_evac: {
      title: 'SCHOOL SAFE EVAC',
      desc: 'Transport student to shelter (School Bus/Shuttle bonus!).',
      color: 0xeab308, pickupLbl: 'BUS STOP EVAC', targetLbl: 'CAMPUS SHELTER',
      stage: 'pickup', rewardPts: 65, rewardHp: 10, bonusDept: 'SCHOOL',
      shelterFilter: s => (s.type === 'church' || s.type === 'police' || s.type === 'store')
    },
    hazmat_clear: {
      title: 'HAZMAT / SMOKE CONTAIN',
      desc: 'Hold inside hazard plume to clear air (Fire/Hazmat bonus!).',
      color: 0xa8a29e, pickupLbl: 'SMOKE / HAZMAT ZONE', targetLbl: 'CLEAR',
      stage: 'contain', holdSec: 4.5, rewardPts: 80, rewardHp: 12, bonusDept: 'FIRE',
      shelterFilter: () => true
    }
  };
  const cfg = specs[kind] || specs.storm_evac;
  const destShelter = findNearestShelter(pickupPos, cfg.shelterFilter) || { cx: -42, cz: -42, name: 'Precinct / Jail Shelter' };
  const targetPos = new THREE.Vector3(destShelter.cx, Math.max(0, getTerrainHeight(destShelter.cx, destShelter.cz)), destShelter.cz);

  const marker = createMissionBeacon(cfg.color, cfg.pickupLbl, 6.2);
  marker.position.copy(pickupPos);
  scene.add(marker);

  let npc = null;
  if (cfg.stage === 'pickup') {
    npc = createStrandedNpcMesh(cfg.color);
    npc.position.copy(pickupPos);
    scene.add(npc);
  }

  activeSideMission = {
    kind,
    title: cfg.title,
    desc: cfg.desc,
    color: cfg.color,
    stage: cfg.stage,
    pickupPos,
    targetPos,
    targetName: destShelter.name || cfg.targetLbl,
    targetMesh: marker,
    npcMesh: npc,
    rewardPts: cfg.rewardPts,
    rewardHp: cfg.rewardHp,
    bonusDept: cfg.bonusDept,
    holdSec: cfg.holdSec || 4.0,
    holdProgress: 0
  };
  playDispatchChime();
  showNotification(`MISSION: ${cfg.title} — ${cfg.desc}`);
  dispatchSpeak(`Side mission started: ${cfg.title}. ${cfg.desc}`, true);
}

function updateWeatherSideMission(dt, pPos) {
  if (!activeSideMission || !pPos) return;
  const m = activeSideMission;
  if (m.targetMesh) m.targetMesh.rotation.y += dt * 1.4;

  const distPickup = Math.hypot(pPos.x - m.pickupPos.x, pPos.z - m.pickupPos.z);
  const distTarget = Math.hypot(pPos.x - m.targetPos.x, pPos.z - m.targetPos.z);

  if (m.stage === 'pickup') {
    const pickRad = activeVehicle ? 13 : 8.5;
    if (distPickup <= pickRad) {
      if (m.kind === 'surge_rescue' && activeVehicle && !isVehicleHighClearance(activeVehicle)) {
        showNotification('Use a Boat, Helicopter, Fire Engine, MRAP, or Bus for surge rescue!');
      } else {
        m.stage = 'deliver';
        scene.remove(m.targetMesh);
        m.targetMesh = createMissionBeacon(0x22c55e, `DROP: ${m.targetName}`, 7.5);
        m.targetMesh.position.copy(m.targetPos);
        scene.add(m.targetMesh);
        playBookingChime();
        showNotification(`Picked up! Deliver to ${m.targetName}.`);
        dispatchSpeak(`Survivor aboard. Head to ${m.targetName}.`, true);
      }
    }
  } else if (m.stage === 'deliver') {
    if (m.npcMesh) {
      if (activeVehicle) {
        const backOff = new THREE.Vector3(0, 0.35, -2.5).applyAxisAngle(_upAxisVec, characterRotationY);
        m.npcMesh.position.copy(activeVehicle.position).add(backOff);
        m.npcMesh.rotation.y = characterRotationY;
      } else {
        const dx = pPos.x - m.npcMesh.position.x, dz = pPos.z - m.npcMesh.position.z;
        const d = Math.hypot(dx, dz);
        if (d > 3.0) {
          m.npcMesh.position.x += (dx / d) * 12 * dt;
          m.npcMesh.position.z += (dz / d) * 12 * dt;
          m.npcMesh.lookAt(pPos.x, 0, pPos.z);
        }
      }
    }
    if (distTarget <= 15.5) {
      const deptBonus = (activeVehicle && activeVehicle.userData && activeVehicle.userData.department === m.bonusDept) ? 35 : 0;
      const totalPts = m.rewardPts + deptBonus;
      playerScore += totalPts;
      playerHealth += m.rewardHp;
      playerWarmth = Math.min(100, playerWarmth + 40);
      playerHydration = Math.min(100, playerHydration + 40);
      playerAir = 100;
      recordCompletedMission({ kind: m.kind, title: m.title, pts: totalPts, bonusDept: deptBonus ? m.bonusDept : '' });
      playBookingChime();
      const bTxt = deptBonus ? ` (+${deptBonus} ${m.bonusDept} Bonus!)` : '';
      showNotification(`MISSION COMPLETE: ${m.title}! +${totalPts} pts${bTxt} +${m.rewardHp} HP`);
      dispatchSpeak(`Mission complete! ${m.title}. Great job.`, true);
      clearSideMission();
    }
  } else if (m.stage === 'contain') {
    if (distPickup <= 14) {
      m.holdProgress += dt;
      if (m.holdProgress >= m.holdSec) {
        const deptBonus = (activeVehicle && activeVehicle.userData && activeVehicle.userData.department === m.bonusDept) ? 35 : 0;
        const totalPts = m.rewardPts + deptBonus;
        playerScore += totalPts;
        playerHealth += m.rewardHp;
        if (m.kind === 'blackout_gen') gridBlackoutActive = false;
        recordCompletedMission({ kind: m.kind, title: m.title, pts: totalPts, bonusDept: deptBonus ? m.bonusDept : '' });
        playBookingChime();
        showNotification(`CONTAINED: ${m.title}! +${totalPts} pts`);
        dispatchSpeak(`${m.title} resolved! Area secured.`, true);
        clearSideMission();
      }
    } else {
      m.holdProgress = Math.max(0, m.holdProgress - dt * 0.5);
    }
  }
}

function updateLightningStrikeHazard(dt, pPos, sheltered) {
  const active = (weatherMode === 'thunderstorm' || weatherMode === 'tornado' || weatherMode === 'hurricane' || hasAlertKind('thunderstorm'));
  if (!active || sheltered || pPos.y > 120) {
    if (lightningStrikeHazard && lightningStrikeHazard.ring) {
      scene.remove(lightningStrikeHazard.ring);
      lightningStrikeHazard = null;
    }
    return;
  }
  if (!lightningStrikeHazard) {
    lightningHazardCooldown -= dt;
    if (lightningHazardCooldown <= 0) {
      const tx = pPos.x + (Math.random() - 0.5) * 14;
      const tz = pPos.z + (Math.random() - 0.5) * 14;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(1.5, 5.2, 24),
        new THREE.MeshBasicMaterial({ color: 0xfef08a, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(tx, 0.25, tz);
      scene.add(ring);
      lightningStrikeHazard = { x: tx, z: tz, timer: 1.85, ring };
      lightningHazardCooldown = weatherMode === 'hurricane' ? 4.5 : 6.8;
    }
    return;
  }
  lightningStrikeHazard.timer -= dt;
  const s = 0.8 + Math.abs(Math.sin(Date.now() * 0.02)) * 0.35;
  lightningStrikeHazard.ring.scale.set(s, s, 1);
  if (lightningStrikeHazard.timer <= 0) {
    const d = Math.hypot(pPos.x - lightningStrikeHazard.x, pPos.z - lightningStrikeHazard.z);
    if (typeof triggerLightningBolt === 'function') triggerLightningBolt();
    scene.remove(lightningStrikeHazard.ring);
    lightningStrikeHazard = null;
    if (d <= 5.8) {
      const wetBonusDmg = playerWetFactor > 0.35 ? 3 : 2;
      applyHazardDamage(wetBonusDmg, `Struck by lightning! (-${wetBonusDmg} HP) Seek building or vehicle shelter.`, 'Lightning strike nearby! Take cover indoors or inside a vehicle.');
    }
  }
}

function updateEarthquakeDebrisHazard(dt, pPos) {
  const active = (weatherMode === 'earthquake' || hasAlertKind('earthquake'));
  if (!active || isVehicleHeavyArmored(activeVehicle) || pPos.y > 15) {
    if (quakeDebrisHazard && quakeDebrisHazard.ring) {
      scene.remove(quakeDebrisHazard.ring);
      quakeDebrisHazard = null;
    }
    return;
  }
  if (!quakeDebrisHazard) {
    quakeDebrisCooldown -= dt;
    if (quakeDebrisCooldown <= 0 && activeShelterInfo.name === 'WALL DEBRIS RISK') {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(1.0, 5.5, 20),
        new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide, transparent: true, opacity: 0.78 })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(pPos.x, 0.28, pPos.z);
      scene.add(ring);
      quakeDebrisHazard = { x: pPos.x, z: pPos.z, timer: 1.9, ring };
      quakeDebrisCooldown = 4.2;
    }
    return;
  }
  quakeDebrisHazard.timer -= dt;
  const s = 0.75 + Math.abs(Math.sin(Date.now() * 0.018)) * 0.35;
  quakeDebrisHazard.ring.scale.set(s, s, 1);
  if (quakeDebrisHazard.timer <= 0) {
    const d = Math.hypot(pPos.x - quakeDebrisHazard.x, pPos.z - quakeDebrisHazard.z);
    scene.remove(quakeDebrisHazard.ring);
    quakeDebrisHazard = null;
    if (d <= 5.6) {
      applyHazardDamage(1, 'Falling debris near tall wall! (-1 HP) Move to open ground.', 'Quake alert: step away from tall walls into open space.');
    }
  }
}

function updateSurvivalHudUI(pPos) {
  const hudRoot = document.getElementById('survival-mission-hud');
  if (hudRoot) {
    const anyDrawerOpen = !!(
      document.querySelector('.hud-sub-panel.open') ||
      document.querySelector('#weather-panel.open') ||
      document.querySelector('#settings-panel.open') ||
      document.querySelector('#time-container.open')
    );
    hudRoot.style.display = (!anyDrawerOpen && gameActive && !isMapView && !judgeCutsceneActive) ? 'flex' : 'none';
  }

  const alertBanner = document.getElementById('survival-alert-banner');
  if (alertBanner) {
    const parts = [];
    if (activeWeatherAlerts.length > 0) {
      parts.push(activeWeatherAlerts.slice(0, 2).map(a => a.event).join(' | '));
    } else if (weatherMode === 'blizzard' || weatherMode === 'storm_surge' || weatherMode === 'tornado' || weatherMode === 'hurricane' || weatherMode === 'flood' || weatherMode === 'earthquake' || weatherMode === 'thunderstorm' || weatherMode === 'heatwave' || weatherMode === 'smoke') {
      parts.push(`${weatherMode.replace('_', ' ').toUpperCase()} HAZARD ACTIVE`);
    } else if (getEffectiveTempF() <= 32) {
      parts.push(`FREEZE DANGER (${Math.round(getEffectiveTempF())}°F)`);
    } else if (getEffectiveHeatF() >= 95) {
      parts.push(`HEAT DANGER (${Math.round(getEffectiveHeatF())}°F)`);
    }
    if (parts.length > 0) {
      alertBanner.textContent = parts.join(' • ');
      alertBanner.style.display = 'block';
    } else {
      alertBanner.style.display = 'none';
    }
  }

  const wEl = document.getElementById('surv-warmth');
  const cEl = document.getElementById('surv-cool');
  const aEl = document.getElementById('surv-air');
  const sEl = document.getElementById('surv-shelter');
  if (wEl) {
    wEl.textContent = `WARM ${Math.round(playerWarmth)}%`;
    wEl.style.color = playerWarmth <= 30 ? '#38bdf8' : '#e2e8f0';
  }
  if (cEl) {
    cEl.textContent = `COOL ${Math.round(playerHydration)}%`;
    cEl.style.color = playerHydration <= 30 ? '#fb923c' : '#e2e8f0';
  }
  if (aEl) {
    aEl.textContent = `AIR ${Math.round(playerAir)}%`;
    aEl.style.color = playerAir <= 35 ? '#f87171' : '#e2e8f0';
  }
  if (sEl) {
    sEl.textContent = activeShelterInfo.name;
    sEl.style.color = activeShelterInfo.sheltered ? '#4ade80' : (activeShelterInfo.name === 'WALL DEBRIS RISK' ? '#ef4444' : '#fde047');
  }

  const mBox = document.getElementById('active-mission-hud');
  const mTitle = document.getElementById('active-mission-title');
  const mDet = document.getElementById('active-mission-detail');
  const mBtn = document.getElementById('mission-offer-btn');
  if (mBox && mTitle && mDet && mBtn) {
    if (activeSideMission && pPos) {
      const target = activeSideMission.stage === 'deliver' ? activeSideMission.targetPos : activeSideMission.pickupPos;
      const dist = Math.round(Math.hypot(pPos.x - target.x, pPos.z - target.z));
      mTitle.textContent = `${activeSideMission.title} (${dist}m)`;
      if (activeSideMission.stage === 'contain') {
        const pct = Math.min(100, Math.round((activeSideMission.holdProgress / activeSideMission.holdSec) * 100));
        mDet.textContent = dist <= 14 ? `Holding zone... ${pct}%` : activeSideMission.desc;
      } else {
        mDet.textContent = activeSideMission.stage === 'deliver' ? `Deliver to ${activeSideMission.targetName}` : activeSideMission.desc;
      }
      mBtn.style.display = 'none';
      mBox.style.display = 'block';
    } else if (pendingMissionOfferKind) {
      mTitle.textContent = 'WEATHER MISSION AVAILABLE';
      mDet.textContent = `Suggested: ${pendingMissionOfferKind.replace('_', ' ').toUpperCase()}`;
      mBtn.style.display = 'inline-block';
      mBox.style.display = 'block';
    } else {
      mBox.style.display = 'none';
    }
  }
}

function resetSurvivalStatsOnRespawn() {
  playerWarmth = 100;
  playerHydration = 100;
  playerAir = 100;
  playerWetFactor = 0;
  coldHpTimer = 0;
  heatHpTimer = 0;
  airHpTimer = 0;
  coldHealBuffer = 0;
  clearElementalHazardMeshes();
}

function updateWeatherSurvivalAndMissions(dt) {
  if (!model || !gameActive || isJailed || judgeCutsceneActive || tourModeActive) {
    updateSurvivalHudUI(model ? model.position : null);
    return;
  }

  // Launch mission queued from missions.html as soon as gameplay is live
  if (_autoStartQueuedMission && pendingMissionOfferKind && !activeSideMission) {
    _autoStartQueuedMission = false;
    startWeatherSideMission(pendingMissionOfferKind);
  }

  const pPos = activeVehicle ? activeVehicle.position : model.position;
  const alerts = getAlertKindsSet();
  activeShelterInfo = evaluateShelterStatus(pPos);

  if (warmingCampfire) {
    warmingCampfire.life -= dt;
    if (warmingCampfire.flame) {
      const f = 0.85 + Math.sin(Date.now() * 0.015) * 0.18;
      warmingCampfire.flame.scale.set(f, f, f);
    }
    if (warmingCampfire.life <= 0) {
      scene.remove(warmingCampfire.mesh);
      warmingCampfire = null;
      showNotification('Warming Flare burned out.');
    }
  }

  const isRainingOrFlooded = (
    weatherMode === 'rain' || weatherMode === 'thunderstorm' || weatherMode === 'flood' ||
    weatherMode === 'storm_surge' || weatherMode === 'hurricane' || weatherMode === 'tornado' ||
    alerts.has('flood') || alerts.has('storm_surge')
  );
  if (isRainingOrFlooded && !activeShelterInfo.sheltered) {
    playerWetFactor = Math.min(1, playerWetFactor + dt * 0.12);
  } else if (activeShelterInfo.warm) {
    playerWetFactor = Math.max(0, playerWetFactor - dt * 0.18);
  } else {
    playerWetFactor = Math.max(0, playerWetFactor - dt * 0.04);
  }

  // 1. Cold / Hypothermia
  const effTempF = getEffectiveTempF();
  const coldDanger = (effTempF <= 45 || weatherMode === 'blizzard' || alerts.has('cold') || alerts.has('blizzard'));
  if (coldDanger && !activeShelterInfo.warm) {
    let drain = effTempF <= 15 ? 9.5 : (effTempF <= 32 ? 5.8 : 2.6);
    if (weatherMode === 'blizzard' || alerts.has('blizzard')) drain += 4.0;
    if (playerWetFactor > 0.25) drain *= (1 + playerWetFactor * 0.65);
    playerWarmth = Math.max(0, playerWarmth - drain * dt);
    if (effTempF <= 32 && playerWarmth <= 35) {
      coldHpTimer += dt;
      const interval = (effTempF <= 15 || weatherMode === 'blizzard') ? 3.0 : 4.5;
      if (coldHpTimer >= interval) {
        coldHpTimer = 0;
        applyHazardDamage(1, `Freezing (${Math.round(effTempF)}°F)! -1 HP — Find warm shelter!`, 'Warning: body temperature dropping. Find warm shelter or deploy a warming flare.');
      }
    }
  } else {
    const recover = activeShelterInfo.warm ? 16 : 6;
    playerWarmth = Math.min(100, playerWarmth + recover * dt);
    coldHpTimer = 0;
    if (activeShelterInfo.warm && playerWarmth >= 85 && playerHealth < 10) {
      coldHealBuffer += dt;
      if (coldHealBuffer >= 4.0) {
        coldHealBuffer = 0;
        playerHealth++;
        showNotification(`Warmed up at ${activeShelterInfo.name} (+1 HP)`);
      }
    }
  }
  updateColdBreath(dt, pPos, effTempF <= 45 && !activeVehicle && !activeShelterInfo.warm);

  // 2. Extreme Heat / Dehydration
  const effHeatF = getEffectiveHeatF();
  const heatDanger = (effHeatF >= 92 || weatherMode === 'heatwave' || alerts.has('heat'));
  if (heatDanger && !activeShelterInfo.cool) {
    const hDrain = effHeatF >= 105 ? 7.5 : (effHeatF >= 98 ? 4.8 : 2.4);
    playerHydration = Math.max(0, playerHydration - hDrain * dt);
    if (effHeatF >= 95 && playerHydration <= 30) {
      heatHpTimer += dt;
      const hInt = effHeatF >= 105 ? 3.5 : 5.0;
      if (heatHpTimer >= hInt) {
        heatHpTimer = 0;
        applyHazardDamage(1, `Heat stress (${Math.round(effHeatF)}°F)! -1 HP — Seek AC / store / hospital!`, 'Heat danger. Move into an air-conditioned shelter or vehicle.');
      }
    }
  } else {
    playerHydration = Math.min(100, playerHydration + (activeShelterInfo.cool ? 15 : 7) * dt);
    heatHpTimer = 0;
  }

  // 3. Flood / Storm Surge Wave Force (spawns even if paired with higher-priority alert like tornado)
  const isSurge = (weatherMode === 'storm_surge' || alerts.has('storm_surge'));
  const isFlood = (weatherMode === 'flood' || alerts.has('flood') || isSurge);
  const waterMesh = getActiveFloodMesh(isFlood, isSurge);
  let waterY = -5;
  if (isFlood && waterMesh) {
    const tW = Date.now() * 0.0022;
    waterY = isSurge ? (2.45 + Math.sin(tW * 1.45) * 0.72) : (1.45 + Math.sin(tW) * 0.18);
    waterMesh.position.y = waterY;
    stormSurgeWaveHeight = waterY;
    if (waterMesh.material && waterMesh.material.color) {
      waterMesh.material.color.setHex(isSurge ? 0x0c4a6e : 0x1d4e89);
    }
  } else {
    stormSurgeWaveHeight = 0;
  }

  const inDeepWater = (isFlood && pPos.y < waterY - 0.15 && !activeShelterInfo.surgeSafe);
  if (inDeepWater) {
    playerWetFactor = 1;
    const wRad = (currentWindDirDeg || 240) * Math.PI / 180;
    const pushSpd = isSurge ? 8.2 : 3.2;
    const tgt = activeVehicle || model;
    tgt.position.x += Math.sin(wRad) * pushSpd * dt;
    tgt.position.z += Math.cos(wRad) * pushSpd * dt;
    if (activeVehicle) model.position.copy(activeVehicle.position);
  }

  // 4. Air Quality / Smoke / Drowning Breath
  const smokeDanger = (weatherMode === 'smoke' || alerts.has('smoke'));
  const badAir = inDeepWater || (smokeDanger && !activeShelterInfo.sealed);
  if (badAir) {
    playerAir = Math.max(0, playerAir - (inDeepWater ? 14 : 6.2) * dt);
    if (playerAir <= 10) {
      airHpTimer += dt;
      if (airHpTimer >= 3.0) {
        airHpTimer = 0;
        applyHazardDamage(1, inDeepWater ? 'Surge / flood water! -1 HP — Reach high ground or boat!' : 'Heavy smoke / bad air! -1 HP — Get indoors or Hazmat rig!');
      }
    }
  } else {
    playerAir = Math.min(100, playerAir + 18 * dt);
    airHpTimer = 0;
  }

  // 5. High Wind Push & Tornado Suction
  const highWindActive = (alerts.has('high_wind') || weatherMode === 'blizzard' || weatherMode === 'hurricane' || weatherMode === 'tornado' || currentWindSpeedKmh >= 42);
  if (highWindActive && !activeShelterInfo.sheltered && pPos.y <= 120) {
    const wRad = (currentWindDirDeg || 240) * Math.PI / 180;
    const gust = Math.min(9.5, Math.max(1.5, currentWindSpeedKmh * 0.08));
    model.position.x += Math.sin(wRad) * gust * dt;
    model.position.z += Math.cos(wRad) * gust * dt;
    if (activeVehicle && !isVehicleHeavyArmored(activeVehicle)) {
      activeVehicle.position.x += Math.sin(wRad) * gust * 0.4 * dt;
      activeVehicle.position.z += Math.cos(wRad) * gust * 0.4 * dt;
    }
  }

  if (tornadoGroup && (weatherMode === 'tornado' || weatherMode === 'hurricane' || alerts.has('tornado'))) {
    const dx = tornadoGroup.position.x - pPos.x;
    const dz = tornadoGroup.position.z - pPos.z;
    const tDist = Math.hypot(dx, dz);
    tornadoHitCooldown = Math.max(0, tornadoHitCooldown - dt);
    if (tDist < 54 && !activeShelterInfo.stormSafe && pPos.y < 140) {
      const pull = (1 - tDist / 54) * (weatherMode === 'tornado' ? 14 : 6);
      const tgt = activeVehicle || model;
      if (tDist > 1) {
        tgt.position.x += (dx / tDist) * pull * dt;
        tgt.position.z += (dz / tDist) * pull * dt;
      }
      if (tDist < 19 && tornadoHitCooldown <= 0) {
        tornadoHitCooldown = 2.6;
        applyHazardDamage(2, 'Tornado debris impact! (-2 HP) Take sturdy shelter immediately!', 'Warning: inside tornado debris zone. Reach a church, hospital, police station, or armored rig.');
      }
    }
  }

  // 6. Telegraphed Lightning & Earthquake Debris
  updateLightningStrikeHazard(dt, pPos, activeShelterInfo.sheltered);
  updateEarthquakeDebrisHazard(dt, pPos);

  // 7. Auto-offer matched weather mission
  const autoKey = `${weatherMode}|${activeWeatherAlerts.map(a => a.kind).sort().join(',')}|${coldDanger ? 'C' : ''}${heatDanger ? 'H' : ''}`;
  if (!activeSideMission && autoKey !== lastAutoOfferKey && (coldDanger || heatDanger || isFlood || smokeDanger || alerts.size > 0 || weatherMode === 'tornado' || weatherMode === 'hurricane' || weatherMode === 'earthquake' || weatherMode === 'thunderstorm' || gridBlackoutActive)) {
    lastAutoOfferKey = autoKey;
    pendingMissionOfferKind = getWeatherMatchedMissionKind();
  }

  const ov = document.getElementById('temp-fx-overlay');
  if (ov) {
    if (inDeepWater) {
      ov.style.boxShadow = 'inset 0 0 85px rgba(2, 132, 199, 0.55)';
      ov.style.background = 'rgba(14, 116, 144, 0.16)';
    } else if (smokeDanger && !activeShelterInfo.sealed) {
      ov.style.boxShadow = 'inset 0 0 80px rgba(87, 83, 78, 0.52)';
      ov.style.background = 'rgba(120, 113, 108, 0.14)';
    } else if (effTempF <= 45 && !activeShelterInfo.warm) {
      const str = Math.min(0.55, (48 - effTempF) * 0.017);
      ov.style.boxShadow = `inset 0 0 80px rgba(56, 189, 248, ${str.toFixed(2)})`;
      ov.style.background = `rgba(186, 230, 253, ${(str * 0.16).toFixed(3)})`;
    } else if (effHeatF >= 90 && !activeShelterInfo.cool) {
      const str = Math.min(0.5, (effHeatF - 86) * 0.02);
      ov.style.boxShadow = `inset 0 0 80px rgba(249, 115, 22, ${str.toFixed(2)})`;
      ov.style.background = `rgba(251, 146, 60, ${(str * 0.16).toFixed(3)})`;
    } else {
      ov.style.boxShadow = 'none';
      ov.style.background = 'transparent';
    }
  }

  updateWeatherSideMission(dt, pPos);
  updateSurvivalHudUI(pPos);
}

function initWeatherSurvivalSystem() {
  initColdBreathParticles();
  const queued = readQueuedMissionFromResource();
  if (queued) {
    pendingMissionOfferKind = queued;
    _autoStartQueuedMission = true;
  }
  document.getElementById('mission-offer-btn')?.addEventListener('click', (e) => {
    e.preventDefault();
    startWeatherSideMission(pendingMissionOfferKind);
  });
  document.getElementById('weather-mission-auto-btn')?.addEventListener('click', (e) => {
    e.preventDefault();
    startWeatherSideMission(null);
  });
  document.getElementById('warming-flare-btn')?.addEventListener('click', (e) => {
    e.preventDefault();
    deployWarmingFlare();
  });
  document.getElementById('cancel-side-mission-btn')?.addEventListener('click', (e) => {
    e.preventDefault();
    pendingMissionOfferKind = null;
    _autoStartQueuedMission = false;
    clearSideMission();
    showNotification('Active side mission cancelled.');
  });
  document.querySelectorAll('.side-mission-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const k = btn.getAttribute('data-mission');
      if (k) startWeatherSideMission(k);
    });
  });
  document.querySelectorAll('.temp-test-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const t = parseFloat(btn.getAttribute('data-temp'));
      if (!isNaN(t)) {
        currentTemperatureF = t;
        currentApparentF = t;
        updateTemperatureExpression();
        const ro = document.getElementById('weather-status-readout');
        if (ro) ro.textContent = `Active: ${weatherMode.toUpperCase()} | Clouds: ${Math.round(currentCloudCover)}% | Temp: ${Math.round(t)}°F (${currentTempLabel}) | Manual Test`;
        showNotification(`Temperature set to ${Math.round(t)}°F (${classifyTemperatureF(t)})`);
      }
    });
  });
}
