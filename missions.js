/**
 * JehovahsaysNetworth — Missions & Weather Survival Resource (missions.js)
 * Strictly CSP-safe (no inline scripts/handlers, no eval), zero third-party links,
 * zero innerHTML with untrusted text (textContent/DOM nodes only), and no lat/lon storage.
 */
(function () {
  'use strict';

  var WEATHER_CACHE_KEY = 'mev_weather_cache';
  var PENDING_MISSION_KEY = 'mev_pending_mission';
  var MISSION_LOG_KEY = 'mev_mission_log_v1';

  var MISSIONS_CATALOG = [
    {
      id: 'cold_rescue',
      title: 'Cold Snap Rescue',
      description: 'Reach a shivering citizen and escort them to a warm shelter (church, house, hospital, fire station, or police precinct) before hypothermia hits.',
      triggers: 'Temp <= 45°F, Snow, Blizzard, NWS Freeze / Frost / Wind Chill / Cold / Winter Weather alerts',
      shelters: 'House, Church, Hospital, Fire Station, Police, enclosed vehicle, parked Fire/EMS unit, or Warming Flare (Key H)',
      bonusDept: 'EMS',
      rewardPts: 65,
      rewardHp: 12,
      bonusPts: 35,
      stageType: 'pickup'
    },
    {
      id: 'heat_aid',
      title: 'Heatwave Cooling Aid',
      description: 'Rescue an overheated citizen and transport them to an air-conditioned cooling center.',
      triggers: 'Heat index >= 92°F, Heatwave mode, NWS Heat Advisory / Warning / Excessive Heat alerts',
      shelters: 'Store, Hospital, Office lobby, Church, or enclosed AC vehicle cab',
      bonusDept: 'EMS',
      rewardPts: 60,
      rewardHp: 12,
      bonusPts: 35,
      stageType: 'pickup'
    },
    {
      id: 'surge_rescue',
      title: 'Flood / Surge Rescue',
      description: 'Operate a Boat, Helicopter, Fire Engine, MRAP, School Bus, or high-clearance truck to evacuate a citizen trapped in rising flood or storm surge water.',
      triggers: 'Flood, Storm Surge, NWS Flash Flood / Flood / Coastal Flood / Storm Surge / Tsunami / High Surf alerts',
      shelters: 'Hospital, Fire Station, Police Precinct, Office, or Church (elevated shelter)',
      bonusDept: 'FIRE',
      rewardPts: 85,
      rewardHp: 15,
      bonusPts: 35,
      stageType: 'pickup'
    },
    {
      id: 'storm_evac',
      title: 'Severe Storm Evac',
      description: 'Evacuate a citizen to a sturdy storm shelter before lightning strikes, high winds, tornado debris, or hurricane bands impact.',
      triggers: 'Severe Thunderstorm, Lightning, Tornado, Hurricane / Tropical Storm alerts',
      shelters: 'Church, Police Precinct, Hospital, Fire Station, or armored rig (Faraday protection in any enclosed vehicle for lightning)',
      bonusDept: 'FIRE',
      rewardPts: 75,
      rewardHp: 12,
      bonusPts: 35,
      stageType: 'pickup'
    },
    {
      id: 'blackout_gen',
      title: 'Grid Blackout Restore',
      description: 'Hold position at a dark emergency generator node for 4 seconds to restore backup power across the shelter sector.',
      triggers: 'Active Grid Blackout or Geomagnetic Storm (Kp >= 5.0)',
      shelters: 'Fire Station, Hospital, or Police Precinct staging nodes',
      bonusDept: 'MILITARY',
      rewardPts: 70,
      rewardHp: 10,
      bonusPts: 35,
      stageType: 'contain'
    },
    {
      id: 'quake_triage',
      title: 'Earthquake Triage',
      description: 'Pick up an injured citizen away from tall falling walls and deliver them to a Hospital, Police, or Fire safe triage point.',
      triggers: 'Earthquake mode or NWS/seismic Earthquake alert',
      shelters: 'Open ground away from tall office walls (h >= 11m), Hospital/Fire/Police triage, or armored rig',
      bonusDept: 'EMS',
      rewardPts: 75,
      rewardHp: 15,
      bonusPts: 35,
      stageType: 'pickup'
    },
    {
      id: 'school_evac',
      title: 'School Safe Evac',
      description: 'Transport a stranded student from the bus stop to the campus shelter. Using a School District bus or shuttle earns a +35 bonus.',
      triggers: 'Default readiness patrol, mild weather, or campus safety drill',
      shelters: 'Church, Police Precinct, or Store safe pickup',
      bonusDept: 'SCHOOL',
      rewardPts: 65,
      rewardHp: 10,
      bonusPts: 35,
      stageType: 'pickup'
    },
    {
      id: 'hazmat_clear',
      title: 'Hazmat / Smoke Contain',
      description: 'Hold inside the smoke or hazmat plume for 4.5 seconds to contain air contamination. Using a Fire/Hazmat unit earns a +35 bonus.',
      triggers: 'Smoke / Air Quality mode, NWS Red Flag / Fire Weather / Smoke / Dust / Ashfall alerts',
      shelters: 'Sealed building interior, Hazmat rig, Ambulance/Clinic, Armored/SWAT/MRAP, Submarine, or Rocket',
      bonusDept: 'FIRE',
      rewardPts: 80,
      rewardHp: 12,
      bonusPts: 35,
      stageType: 'contain'
    }
  ];

  var HAZARD_MATRIX = [
    {
      hazard: 'Cold / Freeze / Frost / Wind Chill (<= 45°F)',
      effect: 'WARM drains (faster with wind chill or rain/flood wetness); cold breath spawns; at <= 32°F and WARM <= 35%, HP drops -1 every 4.5s (3.0s at <= 15°F).',
      shelter: 'Building porch buffer (6.2m; 9.5m emergency buildings), enclosed vehicle, Fire/EMS unit proximity, or Warming Flare (Key H). Rewarms & heals toward 10 HP.',
      mission: 'Cold Snap Rescue'
    },
    {
      hazard: 'Blizzard / Ice Storm / Winter Storm',
      effect: 'Temp forced <= 14°F effective chill, extra +4.0 WARM drain, high-wind lateral push, HP drops -1 every 3.0s when exposed and cold.',
      shelter: 'Sturdy warm shelter, enclosed vehicle, or Warming Flare (Key H).',
      mission: 'Cold Snap Rescue'
    },
    {
      hazard: 'Heatwave / Excessive Heat (>= 92°F)',
      effect: 'COOL (hydration) drains; at >= 95°F and COOL <= 30%, HP drops -1 every 5.0s (3.5s at >= 105°F).',
      shelter: 'AC building shelter (Store, Hospital, Office, Church) or enclosed vehicle cab.',
      mission: 'Heatwave Cooling Aid'
    },
    {
      hazard: 'Flood / Flash Flood',
      effect: 'Flood plane rises to 1.45m (±0.18m), moderate wind-driven push (3.2), wetness=1, AIR drains -14/s underwater, -1 HP every 3.0s at AIR <= 10%.',
      shelter: 'Elevated shelter (Hospital, Fire, Police, Office, Church) or Boat / Heli / Fire / Bus / MRAP / high truck.',
      mission: 'Flood / Surge Rescue'
    },
    {
      hazard: 'Storm Surge / Coastal Flood / Tsunami',
      effect: 'Dark surging waves rise to 2.45m (±0.72m), strong push (8.2) along wind direction, rapid AIR drain (-14/s) and wetness cooling synergy. Spawns even when paired with higher-priority tornado/hurricane alerts.',
      shelter: 'Elevated shelter, Boat, Submarine, Helicopter, Fire Engine, Ladder, Hazmat, Ambulance, Clinic, Bus, MRAP, Cargo, Tank, SWAT, or Semi.',
      mission: 'Flood / Surge Rescue'
    },
    {
      hazard: 'Severe Thunderstorm / Lightning',
      effect: 'Telegraphed yellow lightning target ring (1.85s warning) near exposed players; deals -2 HP dry or -3 HP when wet.',
      shelter: 'Any building shelter or enclosed vehicle (Faraday protection).',
      mission: 'Severe Storm Evac'
    },
    {
      hazard: 'Tornado / Hurricane / Tropical Storm',
      effect: 'High-wind push; Tornado pulls unarmored exposed players inside 54m inward and deals -2 HP debris impact inside 19m.',
      shelter: 'Sturdy shelter (Church, Hospital, Police, Fire, House, Office) or heavy armored rig (Tank, MRAP, SWAT, Armored, Hazmat).',
      mission: 'Severe Storm Evac'
    },
    {
      hazard: 'Smoke / Air Quality / Dust / Red Flag',
      effect: 'AIR drains -6.2/s outdoors; at AIR <= 10%, HP drops -1 every 3.0s.',
      shelter: 'Sealed building shelter or Hazmat / Ambulance / Clinic / Armored / SWAT / MRAP / Sub / Rocket.',
      mission: 'Hazmat / Smoke Contain'
    },
    {
      hazard: 'Earthquake / Aftershock',
      effect: 'Red falling-debris ring triggers ONLY near tall office walls (h >= 11m), dealing -1 HP inside 5.6m.',
      shelter: 'Move into open ground away from tall walls, or shelter inside heavy armored rig.',
      mission: 'Earthquake Triage'
    },
    {
      hazard: 'High Wind / Gale (>= 42 km/h) & Fog',
      effect: 'Lateral gust force pushes exposed players and non-armored vehicles downwind.',
      shelter: 'Building shelter or heavy armored vehicle.',
      mission: 'Severe Storm Evac'
    },
    {
      hazard: 'Grid Blackout / Geomagnetic Kp >= 5.0',
      effect: 'Triggers blackout response mission across shelter sectors.',
      shelter: 'Fire Station, Hospital, or Police backup power node.',
      mission: 'Grid Blackout Restore'
    }
  ];

  // Expose catalog safely on window for cross-page inspection from index.html or tools
  window.JSN_MISSIONS_CATALOG = MISSIONS_CATALOG.slice();
  window.JSN_HAZARD_MATRIX = HAZARD_MATRIX.slice();

  var VALID_IDS = {};
  MISSIONS_CATALOG.forEach(function (m) { VALID_IDS[m.id] = m; });

  function sanitizeText(val, maxLen) {
    if (typeof val !== 'string') return '';
    return val.replace(/[ -]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen || 140);
  }

  function classifyAlert(evRaw) {
    var ev = (evRaw || '').toLowerCase();
    if (ev.indexOf('tornado') !== -1 || ev.indexOf('funnel') !== -1) return 'tornado';
    if (ev.indexOf('hurricane') !== -1 || ev.indexOf('tropical storm') !== -1 || ev.indexOf('typhoon') !== -1 || ev.indexOf('tropical depression') !== -1) return 'hurricane';
    if (ev.indexOf('storm surge') !== -1 || ev.indexOf('coastal flood') !== -1 || ev.indexOf('lakeshore flood') !== -1 || ev.indexOf('tsunami') !== -1 || ev.indexOf('high surf') !== -1) return 'storm_surge';
    if (ev.indexOf('flash flood') !== -1 || ev.indexOf('flood') !== -1) return 'flood';
    if (ev.indexOf('severe thunderstorm') !== -1 || ev.indexOf('thunderstorm') !== -1 || ev.indexOf('lightning') !== -1) return 'thunderstorm';
    if (ev.indexOf('blizzard') !== -1 || ev.indexOf('ice storm') !== -1 || ev.indexOf('winter storm') !== -1 || ev.indexOf('snow squall') !== -1) return 'blizzard';
    if (ev.indexOf('freeze') !== -1 || ev.indexOf('frost') !== -1 || ev.indexOf('wind chill') !== -1 || ev.indexOf('cold') !== -1 || ev.indexOf('winter weather') !== -1 || ev.indexOf('freezing') !== -1) return 'cold';
    if (ev.indexOf('heat') !== -1) return 'heat';
    if (ev.indexOf('red flag') !== -1 || ev.indexOf('fire weather') !== -1 || ev.indexOf('smoke') !== -1 || ev.indexOf('air quality') !== -1 || ev.indexOf('dust') !== -1 || ev.indexOf('ashfall') !== -1) return 'smoke';
    if (ev.indexOf('high wind') !== -1 || ev.indexOf('wind advisory') !== -1 || ev.indexOf('gale') !== -1) return 'high_wind';
    if (ev.indexOf('fog') !== -1) return 'fog';
    if (ev.indexOf('earthquake') !== -1) return 'earthquake';
    return '';
  }

  function safeReadJson(key) {
    try {
      var raw = window.localStorage.getItem(key);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return (parsed && typeof parsed === 'object') ? parsed : null;
    } catch (_e) {
      return null;
    }
  }

  function readWeatherState() {
    var wc = safeReadJson(WEATHER_CACHE_KEY);
    if (!wc) return null;
    var mode = sanitizeText(typeof wc.weatherMode === 'string' ? wc.weatherMode : (typeof wc.mode === 'string' ? wc.mode : 'clear'), 32).toLowerCase();
    var tempF = (typeof wc.tempF === 'number' && isFinite(wc.tempF)) ? wc.tempF : (typeof wc.currentTemperatureF === 'number' && isFinite(wc.currentTemperatureF) ? wc.currentTemperatureF : null);
    var appF = (typeof wc.apparentF === 'number' && isFinite(wc.apparentF)) ? wc.apparentF : (typeof wc.currentApparentF === 'number' && isFinite(wc.currentApparentF) ? wc.currentApparentF : tempF);
    var windKmh = (typeof wc.windSpeedKmh === 'number' && isFinite(wc.windSpeedKmh)) ? wc.windSpeedKmh : (typeof wc.currentWindSpeedKmh === 'number' && isFinite(wc.currentWindSpeedKmh) ? wc.currentWindSpeedKmh : null);
    var kp = (typeof wc.kpIndex === 'number' && isFinite(wc.kpIndex)) ? wc.kpIndex : (typeof wc.currentKpIndex === 'number' && isFinite(wc.currentKpIndex) ? wc.currentKpIndex : null);
    var alerts = [];
    if (Array.isArray(wc.alerts)) {
      wc.alerts.slice(0, 10).forEach(function (a) {
        if (!a || typeof a !== 'object') return;
        var ev = sanitizeText(a.event || '', 80);
        var kind = sanitizeText(a.kind || classifyAlert(ev), 32);
        var sev = sanitizeText(a.severity || 'Advisory', 32);
        var hl = sanitizeText(a.headline || '', 140);
        if (ev || kind) alerts.push({ kind: kind, event: ev || kind, severity: sev, headline: hl });
      });
    }
    return { mode: mode, tempF: tempF, appF: appF, windKmh: windKmh, kp: kp, alerts: alerts };
  }

  function matchMissionFromWeather(wx) {
    if (!wx) return 'school_evac';
    var kinds = {};
    wx.alerts.forEach(function (a) { if (a.kind) kinds[a.kind] = true; });
    if (wx.mode === 'storm_surge' || wx.mode === 'flood' || kinds.storm_surge || kinds.flood) return 'surge_rescue';
    if (wx.mode === 'tornado' || wx.mode === 'hurricane' || wx.mode === 'thunderstorm' || kinds.tornado || kinds.hurricane || kinds.thunderstorm) return 'storm_evac';
    var effTemp = (wx.appF !== null && wx.tempF !== null) ? Math.min(wx.tempF, wx.appF) : wx.tempF;
    if (wx.mode === 'blizzard' || wx.mode === 'snow' || (effTemp !== null && effTemp <= 40) || kinds.cold || kinds.blizzard) return 'cold_rescue';
    var effHeat = (wx.appF !== null && wx.tempF !== null) ? Math.max(wx.tempF, wx.appF) : wx.tempF;
    if (wx.mode === 'heatwave' || (effHeat !== null && effHeat >= 93) || kinds.heat) return 'heat_aid';
    if (wx.mode === 'earthquake' || kinds.earthquake) return 'quake_triage';
    if (wx.mode === 'smoke' || kinds.smoke) return 'hazmat_clear';
    if (wx.kp !== null && wx.kp >= 5.0) return 'blackout_gen';
    return 'school_evac';
  }

  function showToast(msg) {
    var el = document.getElementById('missionToast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('visible');
    window.clearTimeout(showToast._t);
    showToast._t = window.setTimeout(function () {
      el.classList.remove('visible');
    }, 4500);
  }

  function queueMission(kind, navigateToPlay) {
    var spec = VALID_IDS[kind];
    if (!spec) return;
    try {
      window.localStorage.setItem(PENDING_MISSION_KEY, JSON.stringify({
        kind: spec.id,
        title: spec.title,
        requestedAt: Date.now()
      }));
    } catch (_e) {
      // Ignore quota or storage restriction errors cleanly
    }
    renderLog();
    if (navigateToPlay) {
      window.location.href = './play.html?mission=' + encodeURIComponent(spec.id);
    } else {
      showToast('Queued "' + spec.title + '" for play.html.');
    }
  }

  function clearChildren(el) {
    while (el && el.firstChild) el.removeChild(el.firstChild);
  }

  var currentRecommendedId = 'school_evac';
  var currentWxSnapshot = null;

  function renderWeatherBriefing() {
    currentWxSnapshot = readWeatherState();
    currentRecommendedId = matchMissionFromWeather(currentWxSnapshot);
    var recSpec = VALID_IDS[currentRecommendedId] || MISSIONS_CATALOG[0];

    var modeEl = document.getElementById('wxModeVal');
    var tempEl = document.getElementById('wxTempVal');
    var windEl = document.getElementById('wxWindVal');
    var recEl = document.getElementById('wxRecVal');
    var boxEl = document.getElementById('wxAlertBox');
    var sumEl = document.getElementById('wxAlertSummary');
    var listEl = document.getElementById('wxAlertList');

    if (recEl) recEl.textContent = recSpec.title;

    if (!currentWxSnapshot) {
      if (modeEl) modeEl.textContent = 'No Cache';
      if (tempEl) tempEl.textContent = 'Sync in play.html';
      if (windEl) windEl.textContent = '--';
      if (boxEl) boxEl.classList.add('ok');
      if (sumEl) sumEl.textContent = 'No cached weather report in localStorage (mev_weather_cache). Open play.html and sync weather or test manually.';
      clearChildren(listEl);
      return;
    }

    if (modeEl) modeEl.textContent = currentWxSnapshot.mode.replace(/_/g, ' ').toUpperCase();
    if (tempEl) {
      tempEl.textContent = currentWxSnapshot.tempF !== null
        ? Math.round(currentWxSnapshot.tempF) + '°F / Feels ' + Math.round(currentWxSnapshot.appF) + '°F'
        : '--';
    }
    if (windEl) {
      var wPart = currentWxSnapshot.windKmh !== null ? Math.round(currentWxSnapshot.windKmh) + ' km/h' : '--';
      var kPart = currentWxSnapshot.kp !== null ? 'Kp ' + currentWxSnapshot.kp.toFixed(1) : 'Kp --';
      windEl.textContent = wPart + ' | ' + kPart;
    }

    clearChildren(listEl);
    if (currentWxSnapshot.alerts.length > 0) {
      if (boxEl) boxEl.classList.remove('ok');
      if (sumEl) sumEl.textContent = currentWxSnapshot.alerts.length + ' active cached NWS alert(s):';
      currentWxSnapshot.alerts.forEach(function (a) {
        var li = document.createElement('li');
        var strong = document.createElement('strong');
        strong.textContent = a.event + ' (' + a.severity + ')';
        li.appendChild(strong);
        if (a.headline) {
          li.appendChild(document.createTextNode(' — ' + a.headline));
        }
        listEl.appendChild(li);
      });
    } else {
      if (boxEl) boxEl.classList.add('ok');
      if (sumEl) sumEl.textContent = 'No active NWS weather alerts in cached report. Recommended mission matches current mode/temperature.';
    }
  }

  function renderMissionsGrid() {
    var grid = document.getElementById('missionsGrid');
    var searchEl = document.getElementById('missionSearchInput');
    var deptEl = document.getElementById('deptFilterSelect');
    if (!grid) return;

    var q = (searchEl ? searchEl.value : '').toLowerCase().trim();
    var dept = deptEl ? deptEl.value : 'ALL';

    clearChildren(grid);

    var filtered = MISSIONS_CATALOG.filter(function (m) {
      if (dept !== 'ALL' && m.bonusDept !== dept) return false;
      if (!q) return true;
      var hay = (m.id + ' ' + m.title + ' ' + m.description + ' ' + m.triggers + ' ' + m.shelters + ' ' + m.bonusDept).toLowerCase();
      return hay.indexOf(q) !== -1;
    });

    if (filtered.length === 0) {
      var empty = document.createElement('p');
      empty.className = 'meta-line';
      empty.textContent = 'No missions match your current filter.';
      grid.appendChild(empty);
      return;
    }

    filtered.forEach(function (m) {
      var card = document.createElement('article');
      card.className = 'card' + (m.id === currentRecommendedId ? ' recommended' : '');

      var head = document.createElement('div');
      head.className = 'card-head';

      var h3 = document.createElement('h3');
      h3.textContent = m.title;
      head.appendChild(h3);

      if (m.id === currentRecommendedId) {
        var recTag = document.createElement('span');
        recTag.className = 'tag rec';
        recTag.textContent = 'MATCHED';
        head.appendChild(recTag);
      } else {
        var ptsTag = document.createElement('span');
        ptsTag.className = 'tag pts';
        ptsTag.textContent = '+' + m.rewardPts + ' pts';
        head.appendChild(ptsTag);
      }
      card.appendChild(head);

      var p = document.createElement('p');
      p.textContent = m.description;
      card.appendChild(p);

      var metaTrig = document.createElement('div');
      metaTrig.className = 'meta-line';
      var trigLbl = document.createElement('strong');
      trigLbl.textContent = 'Triggers: ';
      metaTrig.appendChild(trigLbl);
      metaTrig.appendChild(document.createTextNode(m.triggers));
      card.appendChild(metaTrig);

      var metaSh = document.createElement('div');
      metaSh.className = 'meta-line';
      var shLbl = document.createElement('strong');
      shLbl.textContent = 'Protection: ';
      metaSh.appendChild(shLbl);
      metaSh.appendChild(document.createTextNode(m.shelters));
      card.appendChild(metaSh);

      var metaRew = document.createElement('div');
      metaRew.className = 'meta-line';
      var rewTag = document.createElement('span');
      rewTag.className = 'tag';
      rewTag.textContent = m.bonusDept + ' +' + m.bonusPts + ' bonus';
      metaRew.appendChild(rewTag);
      metaRew.appendChild(document.createTextNode('  Base: +' + m.rewardPts + ' pts, +' + m.rewardHp + ' HP (' + m.stageType + ')'));
      card.appendChild(metaRew);

      var actions = document.createElement('div');
      actions.className = 'card-actions';

      var launchBtn = document.createElement('button');
      launchBtn.type = 'button';
      launchBtn.className = 'btn btn-launch';
      launchBtn.textContent = 'Queue & Launch';
      launchBtn.addEventListener('click', function () { queueMission(m.id, true); });

      var queueBtn = document.createElement('button');
      queueBtn.type = 'button';
      queueBtn.className = 'btn btn-secondary';
      queueBtn.textContent = 'Queue Only';
      queueBtn.addEventListener('click', function () { queueMission(m.id, false); });

      actions.appendChild(launchBtn);
      actions.appendChild(queueBtn);
      card.appendChild(actions);

      grid.appendChild(card);
    });
  }

  function renderHazardTable() {
    var body = document.getElementById('hazardTableBody');
    if (!body) return;
    clearChildren(body);
    HAZARD_MATRIX.forEach(function (row) {
      var tr = document.createElement('tr');
      [row.hazard, row.effect, row.shelter, row.mission].forEach(function (txt, idx) {
        var td = document.createElement('td');
        if (idx === 0) {
          var s = document.createElement('strong');
          s.textContent = txt;
          td.appendChild(s);
        } else {
          td.textContent = txt;
        }
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });
  }

  function renderLog() {
    var pendingEl = document.getElementById('pendingMissionVal');
    var countEl = document.getElementById('logCountVal');
    var ptsEl = document.getElementById('logPointsVal');
    var listEl = document.getElementById('missionLogList');

    var pending = safeReadJson(PENDING_MISSION_KEY);
    if (pendingEl) {
      if (pending && typeof pending.kind === 'string' && VALID_IDS[pending.kind]) {
        pendingEl.textContent = VALID_IDS[pending.kind].title;
      } else {
        pendingEl.textContent = 'None';
      }
    }

    var rawLog = [];
    try {
      var parsed = JSON.parse(window.localStorage.getItem(MISSION_LOG_KEY) || '[]');
      if (Array.isArray(parsed)) rawLog = parsed;
    } catch (_e) {
      rawLog = [];
    }

    var totalPts = 0;
    rawLog.forEach(function (entry) {
      if (entry && typeof entry.pts === 'number' && isFinite(entry.pts)) totalPts += entry.pts;
    });
    if (countEl) countEl.textContent = String(rawLog.length);
    if (ptsEl) ptsEl.textContent = String(totalPts);

    if (!listEl) return;
    clearChildren(listEl);
    if (rawLog.length === 0) {
      var empty = document.createElement('li');
      empty.textContent = 'No completed missions recorded yet. Launch one from this page or press G in play.html.';
      listEl.appendChild(empty);
      return;
    }

    rawLog.slice().reverse().slice(0, 20).forEach(function (entry) {
      var li = document.createElement('li');
      var left = document.createElement('span');
      var titleStr = sanitizeText(entry.title || entry.kind || 'Mission', 80);
      left.textContent = titleStr + (entry.bonusDept ? ' [' + sanitizeText(entry.bonusDept, 24) + ' bonus]' : '');
      var right = document.createElement('strong');
      var dtStr = '';
      if (typeof entry.completedAt === 'number' && isFinite(entry.completedAt)) {
        try { dtStr = ' — ' + new Date(entry.completedAt).toLocaleString(); } catch (_e) { dtStr = ''; }
      }
      right.textContent = '+' + (typeof entry.pts === 'number' ? entry.pts : 0) + ' pts' + dtStr;
      li.appendChild(left);
      li.appendChild(right);
      listEl.appendChild(li);
    });
  }

  function speakBriefing() {
    if (!('speechSynthesis' in window)) {
      showToast('Speech synthesis is unavailable in this browser.');
      return;
    }
    var rec = VALID_IDS[currentRecommendedId] || MISSIONS_CATALOG[0];
    var parts = ['JehovahsaysNetworth mission briefing.'];
    if (currentWxSnapshot) {
      parts.push('Cached weather mode is ' + currentWxSnapshot.mode.replace(/_/g, ' ') + '.');
      if (currentWxSnapshot.tempF !== null) {
        parts.push('Temperature is ' + Math.round(currentWxSnapshot.tempF) + ' degrees Fahrenheit, feels like ' + Math.round(currentWxSnapshot.appF) + '.');
      }
      if (currentWxSnapshot.alerts.length > 0) {
        parts.push('Active alerts: ' + currentWxSnapshot.alerts.map(function (a) { return a.event; }).join(', ') + '.');
      }
    } else {
      parts.push('No cached weather report found yet.');
    }
    parts.push('Recommended mission: ' + rec.title + '. ' + rec.description);
    try {
      window.speechSynthesis.cancel();
      var utt = new SpeechSynthesisUtterance(parts.join(' '));
      utt.rate = 1.0;
      window.speechSynthesis.speak(utt);
      showToast('Reading weather and mission briefing aloud.');
    } catch (_e) {
      showToast('Unable to start voice briefing.');
    }
  }

  function updateOnlineStatus() {
    var badge = document.getElementById('offlineBadge');
    if (badge) {
      badge.textContent = navigator.onLine ? 'Status: Online (Local-First Ready)' : 'Status: Offline (Airplane Mode Ready)';
    }
  }

  function registerWorker() {
    var line = document.getElementById('swStatusLine');
    if (!('serviceWorker' in navigator)) {
      if (line) line.textContent = 'Service Worker unsupported in this browser; localStorage mission queue still works.';
      return;
    }
    navigator.serviceWorker.register('./sw.js', { scope: './' })
      .then(function () {
        if (line) line.textContent = 'Offline Service Worker active (./sw.js). Add ./missions.html and ./missions.js to ASSETS_TO_CACHE for full offline lock.';
      })
      .catch(function (err) {
        if (line) line.textContent = 'Service Worker note: ' + (err && err.message ? err.message : 'not registered');
      });
  }

  function init() {
    renderWeatherBriefing();
    renderMissionsGrid();
    renderHazardTable();
    renderLog();
    updateOnlineStatus();
    registerWorker();

    var searchEl = document.getElementById('missionSearchInput');
    var deptEl = document.getElementById('deptFilterSelect');
    if (searchEl) searchEl.addEventListener('input', renderMissionsGrid);
    if (deptEl) deptEl.addEventListener('change', renderMissionsGrid);

    var launchRec = document.getElementById('launchRecommendedBtn');
    if (launchRec) launchRec.addEventListener('click', function () { queueMission(currentRecommendedId, true); });

    var speakBtn = document.getElementById('speakBriefingBtn');
    if (speakBtn) speakBtn.addEventListener('click', speakBriefing);

    var stopBtn = document.getElementById('stopSpeechBtn');
    if (stopBtn) stopBtn.addEventListener('click', function () {
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    });

    var refreshBtn = document.getElementById('refreshCacheBtn');
    if (refreshBtn) refreshBtn.addEventListener('click', function () {
      renderWeatherBriefing();
      renderMissionsGrid();
      showToast('Weather cache refreshed.');
    });

    var clearPendingBtn = document.getElementById('clearPendingBtn');
    if (clearPendingBtn) clearPendingBtn.addEventListener('click', function () {
      try { window.localStorage.removeItem(PENDING_MISSION_KEY); } catch (_e) {}
      renderLog();
      showToast('Queued mission cleared.');
    });

    var clearLogBtn = document.getElementById('clearLogBtn');
    if (clearLogBtn) clearLogBtn.addEventListener('click', function () {
      try { window.localStorage.removeItem(MISSION_LOG_KEY); } catch (_e) {}
      renderLog();
      showToast('Completed mission log cleared.');
    });

    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);
    window.addEventListener('storage', function (ev) {
      if (ev.key === WEATHER_CACHE_KEY || ev.key === PENDING_MISSION_KEY || ev.key === MISSION_LOG_KEY) {
        renderWeatherBriefing();
        renderMissionsGrid();
        renderLog();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
