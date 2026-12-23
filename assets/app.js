/* Rootzone — client-side irrigation forecast */
(function () {
  'use strict';

  const M = window.ROOTZONE_MODEL;
  const $ = s => document.querySelector(s);
  const DAY = 86400000;
  const FIELD_CAPACITY = 0.30;   // target after irrigation, m3/m3
  const LAYER_MM = 70;           // top 7 cm of soil, in mm of depth

  /* ---------- model ---------- */
  function predict(treeSet, x) {
    let s = treeSet.init;
    const trees = treeSet.trees;
    for (let t = 0; t < trees.length; t++) {
      const tr = trees[t];
      let node = 0;
      while (tr.l[node] !== -1) node = x[tr.f[node]] <= tr.th[node] ? tr.l[node] : tr.r[node];
      s += treeSet.lr * tr.v[node];
    }
    return s;
  }

  function features(ctx, h) {
    const pCum = ctx.forecast.p.slice(0, h).reduce((a, b) => a + (b || 0), 0);
    const eCum = ctx.forecast.et0.slice(0, h).reduce((a, b) => a + (b || 0), 0);
    const tMean = ctx.forecast.temp.slice(0, h).reduce((a, b) => a + (b || 0), 0) / h;
    const doy = dayOfYear(ctx.today);
    const ang = 2 * Math.PI * doy / 365;
    return [
      ctx.sm0, ctx.sm1, ctx.pToday, ctx.et0Today, ctx.tempToday,
      pCum, eCum, tMean, ctx.sm0 - ctx.sm1, ctx.daysSinceRain,
      Math.sin(ang), Math.cos(ang), ctx.lat / 30, h,
    ];
  }

  function dayOfYear(iso) {
    const d = new Date(iso + 'T00:00:00Z');
    return Math.floor((d - Date.UTC(d.getUTCFullYear(), 0, 0)) / DAY);
  }

  function daysSinceRain(past) {
    for (let i = past.length - 1; i >= 0; i--) {
      if ((past[i] || 0) >= 2) return Math.min(30, past.length - 1 - i);
    }
    return 30;
  }

  /* ---------- data ---------- */
  const FIELDS = 'precipitation_sum,et0_fao_evapotranspiration,soil_moisture_0_to_7cm_mean,soil_moisture_7_to_28cm_mean,temperature_2m_mean';

  async function fetchLive(site) {
    const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + site.lat + '&longitude=' + site.lon +
      '&daily=' + FIELDS + '&past_days=14&forecast_days=7&timezone=auto';
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new Error('weather service answered ' + r.status);
    const d = await r.json();
    const daily = d.daily;
    const nPast = daily.time.length - 7;
    const past = daily.time.slice(0, nPast);
    return {
      source: 'live',
      today: past[past.length - 1],
      sm0: daily.soil_moisture_0_to_7cm_mean[nPast - 1],
      sm1: daily.soil_moisture_7_to_28cm_mean[nPast - 1],
      pToday: daily.precipitation_sum[nPast - 1] || 0,
      et0Today: daily.et0_fao_evapotranspiration[nPast - 1] || 0,
      tempToday: daily.temperature_2m_mean[nPast - 1] || 0,
      daysSinceRain: daysSinceRain(daily.precipitation_sum.slice(0, nPast)),
      pastP: daily.precipitation_sum.slice(0, nPast),
      forecast: {
        time: daily.time.slice(nPast),
        p: daily.precipitation_sum.slice(nPast),
        et0: daily.et0_fao_evapotranspiration.slice(nPast),
        temp: daily.temperature_2m_mean.slice(nPast),
      },
    };
  }

  function snapshot(site) {
    const s = site.last120 || site.last30;
    const n = s.time.length;
    return {
      source: 'snapshot',
      today: s.time[n - 1],
      sm0: s.sm0[n - 1],
      sm1: s.sm1[n - 1],
      pToday: s.p[n - 1] || 0,
      et0Today: s.et0[n - 1] || 0,
      tempToday: s.temp[n - 1] || 0,
      daysSinceRain: daysSinceRain(s.p),
      pastP: s.p,
      forecast: {
        time: [1, 2, 3, 4, 5, 6, 7].map(k => new Date(Date.parse(s.time[n - 1] + 'T00:00:00Z') + k * DAY).toISOString().slice(0, 10)),
        p: s.p.slice(-7),
        et0: s.et0.slice(-7),
        temp: s.temp.slice(-7),
      },
    };
  }

  /* ---------- render ---------- */
  let state = null;

  function fmtDate(iso) {
    return new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  }

  function renderGauge(sm0, thr) {
    const min = 0.05, max = 0.35, cx = 100, cy = 104;
    const clamp = v => Math.max(min, Math.min(max, v));
    const frac = v => (clamp(v) - min) / (max - min);
    const pt = (r, v) => {
      const a = Math.PI - frac(v) * Math.PI;
      return [cx + r * Math.cos(a), cy - r * Math.sin(a)];
    };
    const band = (from, to, color, w) => {
      const pts = [];
      for (let i = 0; i <= 40; i++) {
        const v = from + (to - from) * i / 40;
        const [x, y] = pt(72, v);
        pts.push(`${x.toFixed(2)},${y.toFixed(2)}`);
      }
      return `<polyline points="${pts.join(' ')}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>`;
    };
    const [nx, ny] = pt(56, sm0);
    const [tx1, ty1] = pt(84, thr);
    const [tx2, ty2] = pt(62, thr);
    $('#gauge').innerHTML = `
      ${band(min, thr, 'rgba(226,96,63,.62)', 9)}
      ${band(thr, max, 'rgba(53,194,160,.38)', 9)}
      <line x1="${tx1.toFixed(2)}" y1="${ty1.toFixed(2)}" x2="${tx2.toFixed(2)}" y2="${ty2.toFixed(2)}" stroke="#e9a13b" stroke-width="2.5"/>
      <line x1="${cx}" y1="${cy}" x2="${nx.toFixed(2)}" y2="${ny.toFixed(2)}" stroke="#eef2ec" stroke-width="2" stroke-linecap="round"/>
      <circle cx="${cx}" cy="${cy}" r="3.6" fill="#eef2ec"/>
      <text x="12" y="122" font-family="IBM Plex Mono, monospace" font-size="7.5" fill="#7f8f84">dry</text>
      <text x="172" y="122" font-family="IBM Plex Mono, monospace" font-size="7.5" fill="#7f8f84">wet</text>
      <text x="${cx}" y="134" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="21" fill="#eef2ec">${sm0.toFixed(3)}</text>
      <text x="${cx}" y="143" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="6.5" fill="#7f8f84">m³/m³</text>`;
  }

  function renderSpark(site) {
    const s = site.last120 || site.last30;
    const W = 420, H = 90, L = 4, R = 4, T = 10, B = 16;
    const lo = Math.min.apply(null, s.sm0) - 0.01, hi = Math.max.apply(null, s.sm0) + 0.01;
    const x = i => L + i * (W - L - R) / (s.sm0.length - 1);
    const y = v => H - B - (v - lo) / Math.max(0.001, hi - lo) * (H - T - B);
    const pts = s.sm0.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    const area = `M${x(0).toFixed(1)},${H - B} L` + s.sm0.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' L') + ` L${x(s.sm0.length - 1).toFixed(1)},${H - B} Z`;
    const last = s.sm0[s.sm0.length - 1];
    const first = s.sm0[0];
    const delta = last - first;
    $('#spark').innerHTML = `
      <path d="${area}" fill="rgba(53,194,160,.12)"/>
      <polyline points="${pts}" fill="none" stroke="#35c2a0" stroke-width="1.8" stroke-linejoin="round"/>
      <circle cx="${x(s.sm0.length - 1).toFixed(1)}" cy="${y(last).toFixed(1)}" r="3" fill="#35c2a0"/>`;
    $('#sparkSite').textContent = site.name;
    $('#sparkFoot').innerHTML = `<b>${last.toFixed(3)}</b> today · ${delta >= 0 ? 'up' : 'down'} ${Math.abs(delta * 1000).toFixed(0)} points over 120 days · observed`;
  }

  function renderChart(preds, ctx, thr) {
    const W = 640, H = 260, L = 46, R = 16, T = 18, B = 54;
    const ys = preds.concat([thr, ctx.sm0]);
    const lo = Math.min(0.08, Math.min.apply(null, ys) - 0.02);
    const hi = Math.max(0.34, Math.max.apply(null, ys) + 0.02);
    const x = i => L + i * (W - L - R) / 6;
    const y = v => H - B - (v - lo) / (hi - lo) * (H - T - B);
    const maxRain = Math.max(1, Math.max.apply(null, ctx.forecast.p.map(v => v || 0)));
    const rainH = v => (v || 0) / maxRain * 26;

    let g = '';
    for (let k = 0; k <= 4; k++) {
      const v = lo + (hi - lo) * k / 4;
      g += `<line x1="${L}" y1="${y(v)}" x2="${W - R}" y2="${y(v)}" stroke="#243129" stroke-width=".8"/>`;
      g += `<text x="${L - 8}" y="${y(v) + 3}" font-family="IBM Plex Mono, monospace" font-size="8" fill="#7f8f84" text-anchor="end">${v.toFixed(2)}</text>`;
    }
    ctx.forecast.p.forEach((v, i) => {
      const h = rainH(v);
      g += `<rect x="${x(i) - 9}" y="${H - B + 4}" width="18" height="${h}" fill="#4fb3e8" opacity=".55" rx="1"/>`;
      if (v >= 0.5) g += `<text x="${x(i)}" y="${H - B + 4 + h + 8}" font-family="IBM Plex Mono, monospace" font-size="7.5" fill="#4fb3e8" text-anchor="middle">${v.toFixed(0)}</text>`;
    });
    g += `<line x1="${L}" y1="${y(thr)}" x2="${W - R}" y2="${y(thr)}" stroke="#e9a13b" stroke-width="1.3" stroke-dasharray="5 4"/>`;
    g += `<line x1="${L}" y1="${y(ctx.sm0)}" x2="${W - R}" y2="${y(ctx.sm0)}" stroke="#7f8f84" stroke-width="1" opacity=".7"/>`;
    const pts = preds.map((v, i) => `${x(i + 1).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    g += `<polyline points="${x(0).toFixed(1)},${y(ctx.sm0).toFixed(1)} ${pts}" fill="none" stroke="#35c2a0" stroke-width="2.2" stroke-linejoin="round"/>`;
    preds.forEach((v, i) => {
      const below = v < thr;
      g += `<circle cx="${x(i + 1)}" cy="${y(v)}" r="3.6" fill="${below ? '#e9a13b' : '#35c2a0'}"/>`;
      g += `<text x="${x(i + 1)}" y="${H - 6}" font-family="IBM Plex Mono, monospace" font-size="8" fill="#7f8f84" text-anchor="middle">${fmtDate(ctx.forecast.time[i]).replace(/^\w+, /, '')}</text>`;
    });
    g += `<text x="${L}" y="${T}" font-family="IBM Plex Mono, monospace" font-size="8" fill="#7f8f84">m³/m³</text>`;

    $('#chart').innerHTML = g;
  }

  function renderAdvice(preds, ctx, thr) {
    const firstLow = preds.findIndex(v => v < thr);
    const cards = [];
    const nowLow = ctx.sm0 < thr;
    cards.push(`<div class="adv ${nowLow ? 'now' : 'ok'}">
      <div class="d">Today</div>
      <div class="v">${ctx.sm0.toFixed(3)}</div>
      <p class="n">${nowLow ? 'Already below your threshold. Water before the week starts.' : 'Above your threshold. Nothing due today.'}</p>
    </div>`);

    if (firstLow === -1) {
      cards.push(`<div class="adv ok"><div class="d">This week</div><div class="v">No irrigation</div>
        <p class="n">The forecast stays above ${thr.toFixed(2)} for all seven days.</p></div>`);
    } else {
      const need = Math.max(0, (FIELD_CAPACITY - preds[firstLow])) * LAYER_MM;
      cards.push(`<div class="adv now"><div class="d">Day ${firstLow + 1} · ${fmtDate(ctx.forecast.time[firstLow])}</div>
        <div class="v">${need.toFixed(0)} mm</div>
        <p class="n">First day below ${thr.toFixed(2)}. That depth lifts the top ${LAYER_MM} mm back to field capacity (${FIELD_CAPACITY.toFixed(2)}).</p></div>`);
    }

    const rainIdx = ctx.forecast.p.reduce((best, v, i, a) => (v || 0) > (a[best] || 0) ? i : best, 0);
    const rainMax = ctx.forecast.p[rainIdx] || 0;
    cards.push(`<div class="adv"><div class="d">Wettest day</div><div class="v">${rainMax.toFixed(0)} mm</div>
      <p class="n">${rainMax >= 1 ? fmtDate(ctx.forecast.time[rainIdx]) + ' · ' + (rainMax >= 10 ? 'enough to skip a scheduled watering.' : 'too little to skip one on its own.') : 'No rain forecast this week.'}</p></div>`);

    $('#advice').innerHTML = cards.join('');
  }

  function renderWeek(preds, ctx, thr) {
    const rows = ctx.forecast.time.map((t, i) => `
      <tr class="${preds[i] < thr ? 'low' : ''}">
        <td>${fmtDate(t)}</td>
        <td class="n">${(ctx.forecast.p[i] || 0).toFixed(1)}</td>
        <td class="n">${(ctx.forecast.et0[i] || 0).toFixed(1)}</td>
        <td class="n">${(ctx.forecast.temp[i] || 0).toFixed(1)}</td>
        <td class="n">${preds[i].toFixed(3)}</td>
      </tr>`).join('');
    $('#week').innerHTML = `<thead><tr><th>Day</th><th>Rain mm</th><th>ET₀ mm</th><th>Temp °C</th><th>Forecast moisture</th></tr></thead><tbody>${rows}</tbody>`;
  }

  function renderMetrics() {
    const bh = M.metrics.by_horizon;
    const rows = Object.keys(bh).map(h => {
      const r = bh[h];
      const best = r.model.rmse <= Math.min(r.persistence.rmse, r.fao56.rmse, r.ridge.rmse);
      return `<tr class="${best ? 'best' : ''}"><td>Day ${h}</td><td>${r.model.rmse.toFixed(4)}</td><td>${r.persistence.rmse.toFixed(4)}</td><td>${r.fao56.rmse.toFixed(4)}</td><td>${r.ridge.rmse.toFixed(4)}</td></tr>`;
    }).join('');
    $('#metrics').innerHTML = `<thead><tr><th>Horizon</th><th>Rootzone</th><th>Persistence</th><th>FAO-56</th><th>Linear</th></tr></thead><tbody>${rows}</tbody>`;
  }

  function renderBars() {
    const bh = M.metrics.by_horizon;
    const W = 360, H = 260, L = 34, B = 34, T = 12, R = 8;
    const hs = Object.keys(bh);
    const maxV = Math.max.apply(null, hs.map(h => Math.max(bh[h].model.rmse, bh[h].persistence.rmse)));
    const bw = (W - L - R) / hs.length;
    let g = '';
    for (let k = 0; k <= 3; k++) {
      const v = maxV * k / 3;
      const y = H - B - (v / maxV) * (H - T - B);
      g += `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" stroke="#243129" stroke-width=".8"/>`;
      g += `<text x="${L - 6}" y="${y + 3}" font-family="IBM Plex Mono, monospace" font-size="7.5" fill="#7f8f84" text-anchor="end">${v.toFixed(3)}</text>`;
    }
    hs.forEach((h, i) => {
      const r = bh[h];
      const x0 = L + i * bw;
      const w = bw * 0.3;
      const hm = (r.model.rmse / maxV) * (H - T - B);
      const hp = (r.persistence.rmse / maxV) * (H - T - B);
      g += `<rect x="${x0 + bw * 0.12}" y="${H - B - hm}" width="${w}" height="${hm}" fill="#35c2a0" rx="1"/>`;
      g += `<rect x="${x0 + bw * 0.5}" y="${H - B - hp}" width="${w}" height="${hp}" fill="#4a5a50" rx="1"/>`;
      g += `<text x="${x0 + bw * 0.5}" y="${H - 16}" font-family="IBM Plex Mono, monospace" font-size="7.5" fill="#7f8f84" text-anchor="middle">D${h}</text>`;
    });
    g += `<text x="${L}" y="${H - 2}" font-family="IBM Plex Mono, monospace" font-size="7.5" fill="#35c2a0">model</text>`;
    g += `<text x="${L + 42}" y="${H - 2}" font-family="IBM Plex Mono, monospace" font-size="7.5" fill="#8a9a90">persistence</text>`;
    $('#bars').innerHTML = g;
  }

  /* ---------- run ---------- */
  async function run() {
    const siteName = $('#site').value;
    const site = M.sites.find(s => s.name === siteName);
    const thr = parseFloat($('#thr').value);
    const btn = $('#run');
    btn.disabled = true;
    $('#status').textContent = 'Reading the last two weeks for ' + siteName + '…';

    let ctx;
    try {
      ctx = await fetchLive(site);
    } catch (err) {
      ctx = snapshot(site);
    }
    ctx.lat = site.lat;

    const preds = [];
    for (let h = 1; h <= M.horizon_max; h++) preds.push(predict(M.sm0, features(ctx, h)));

    state = { site, thr, ctx, preds };
    renderGauge(ctx.sm0, thr);
    renderSpark(site);
    $('#nowNote').textContent = ctx.source === 'live'
      ? 'Observed at ' + fmtDate(ctx.today) + ', 0–7 cm layer, from the Open-Meteo ERA5-Land grid for this district.'
      : 'Bundled snapshot from ' + fmtDate(ctx.today) + '; the weather service could not be reached, so the forecast uses that week as its weather.';
    renderChart(preds, ctx, thr);
    renderAdvice(preds, ctx, thr);
    renderWeek(preds, ctx, thr);
    $('#status').innerHTML = ctx.source === 'live'
      ? 'Forecast built from <b>live Open-Meteo data</b> for ' + siteName + ', today ' + fmtDate(ctx.today) + '.'
      : 'Offline snapshot for ' + siteName + ' (' + fmtDate(ctx.today) + '). Live weather was unavailable.';
    btn.disabled = false;
  }

  /* ---------- boot ---------- */
  $('#site').innerHTML = M.sites.map(s => `<option value="${s.name}">${s.name}</option>`).join('');
  $('#thr').addEventListener('input', e => {
    $('#thrVal').textContent = parseFloat(e.target.value).toFixed(2);
    if (state) {
      renderGauge(state.ctx.sm0, parseFloat(e.target.value));
      renderChart(state.preds, state.ctx, parseFloat(e.target.value));
      renderAdvice(state.preds, state.ctx, parseFloat(e.target.value));
      renderWeek(state.preds, state.ctx, parseFloat(e.target.value));
    }
  });
  $('#run').addEventListener('click', run);
  $('#site').addEventListener('change', run);
  renderMetrics();
  renderBars();
  run();
})();
