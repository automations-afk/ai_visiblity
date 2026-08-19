(() => {
      const nav = document.getElementById('nav');
      const revealEls = document.querySelectorAll('.reveal');
      const observer = new IntersectionObserver(entries => {
        entries.forEach(e => { 
          if (e.isIntersecting) {
            e.target.classList.add('in'); 
            observer.unobserve(e.target);
          }
        });
      }, { threshold: .12 });
      revealEls.forEach(el => observer.observe(el));

      let lastScrolled = false;
      window.addEventListener('scroll', () => {
        const shouldBeScrolled = window.scrollY > 24;
        if (shouldBeScrolled !== lastScrolled) {
          nav.classList.toggle('scrolled', shouldBeScrolled);
          lastScrolled = shouldBeScrolled;
        }
      }, { passive: true });

      // Small magnetic button effect.
      document.querySelectorAll('.magnetic').forEach(btn => {
        btn.addEventListener('pointermove', e => {
          const r = btn.getBoundingClientRect();
          const x = (e.clientX - r.left - r.width / 2) * .08;
          const y = (e.clientY - r.top - r.height / 2) * .08;
          btn.style.transform = `translate(${x}px,${y}px)`;
        });
        btn.addEventListener('pointerleave', () => btn.style.transform = '');
      });

      // FAQ.
      document.querySelectorAll('.faq-q').forEach(q => {
        q.addEventListener('click', () => q.closest('.faq-item').classList.toggle('open'));
      });

      // Live checker — talks to the real Grayn AEO backend (no auth needed,
      // these are the deliberately-public landing-page endpoints).
      const API_BASE = 'https://grayn-aeo-production.up.railway.app';
      // For local backend testing, swap the line above for:
      // const API_BASE = 'http://localhost:8000';

      const form = document.getElementById('checkForm');
      const domain = document.getElementById('domain');
      const country = document.getElementById('country');
      const button = document.getElementById('checkButton');
      const rail = document.getElementById('rail');
      const resultWrap = document.getElementById('resultWrap');
      const resultContent = document.getElementById('resultContent');
      const reset = document.getElementById('reset');
      const r = [document.getElementById('r1'), document.getElementById('r2'), document.getElementById('r3')];
      let mode = 'brand', running = false;

      document.getElementById('brandMode').onclick = () => {
        mode = 'brand'; document.getElementById('brandMode').classList.add('active'); document.getElementById('competitorMode').classList.remove('active'); domain.placeholder = 'yourcompany.com';
      };
      document.getElementById('competitorMode').onclick = () => {
        mode = 'competitor'; document.getElementById('competitorMode').classList.add('active'); document.getElementById('brandMode').classList.remove('active'); domain.placeholder = 'yourcompany.com';
      };

      const clean = s => (s || '').trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0].slice(0, 60);
      function escapeHTML(s) { const d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML }

      // Basic client-side abuse guard. /public/audit has no rate limiting on
      // the backend — each submission spends real API credits (6 provider
      // calls + judge calls) — so refuse to re-run the exact same domain
      // within 5 minutes from this browser rather than let a double-click or
      // repeated resubmission burn credits for nothing new.
      const COOLDOWN_MS = 5 * 60 * 1000;
      function onCooldown(key) {
        try {
          const last = Number(localStorage.getItem('grayn_check_' + key) || 0);
          return Date.now() - last < COOLDOWN_MS;
        } catch (e) { return false; } // localStorage unavailable (e.g. file:// in some browsers) -- fail open
      }
      function markChecked(key) {
        try { localStorage.setItem('grayn_check_' + key, String(Date.now())); } catch (e) { }
      }

      function setRail(step) { // step: 0 (reset), 1 (reading), 2 (scanning), 3 (done)
        r.forEach(x => x.className = 'rail-item');
        for (let i = 0; i < step - 1; i++) r[i].className = 'rail-item done';
        if (step >= 1 && step <= 3) r[step - 1].classList.add(step === 3 ? 'done' : 'active');
      }

      function scoreBadge(score) {
        if (score >= 60) return { cls: 'good', label: 'Strong visibility' };
        if (score >= 30) return { cls: 'partial', label: 'Partial gap' };
        return { cls: 'bad', label: 'Contested gap' };
      }

      // One metric card in the top row (mirrors the dashboard's own
      // AI Visibility / Share of Voice / Ranking / Brand Strength / Sentiment
      // cards). `deltaCls` lets a caller flag a value as good/bad; omitted
      // for figures a single one-off scan can't show a trend for.
      function metricCardHTML(label, value, sub) {
        return `<div class="metric-card">
          <div class="metric-label">${escapeHTML(label)}</div>
          <div class="metric-value">${value}</div>
          ${sub ? `<div class="metric-sub">${escapeHTML(sub)}</div>` : ''}
        </div>`;
      }

      // Renders one /public/audit result (used for both "Check my brand" and
      // the per-row "check their visibility" action in competitor mode).
      function auditResultHTML(d, result) {
        const badge = scoreBadge(result.score);
        const gaps = result.gaps || [];
        const leaderboard = result.leaderboard || [];
        const visibilityLeaderboard = result.visibilityLeaderboard || [];
        const citedPages = result.topCitedPages || [];
        const brandLabel = result.brandName || d;

        const metrics = [
          metricCardHTML('AI Visibility', `${escapeHTML(result.citedCount)}%`, `cited on ${escapeHTML(result.citedCount)}% of test queries`),
          metricCardHTML('Share of Voice', `${escapeHTML(result.shareOfVoice)}%`, 'of all mentions across test queries'),
          result.ranking
            ? metricCardHTML('Ranking', `#${escapeHTML(result.ranking.position)}`, `of ${escapeHTML(result.ranking.total)} brands seen`)
            : metricCardHTML('Ranking', '—', 'not enough data yet'),
          metricCardHTML('AI Brand Strength', escapeHTML(result.brandStrength), 'composite of authority + sentiment'),
          result.sentiment
            ? metricCardHTML('Sentiment', escapeHTML(result.sentiment.score), escapeHTML(result.sentiment.label))
            : metricCardHTML('Sentiment', '—', 'not mentioned in this scan'),
        ].join('');

        return `<div class="scanmsg">Scan complete for <b>${escapeHTML(d)}</b>. Here's what Grayn found across ChatGPT and DeepSeek.</div>
        <div class="result">
          <div class="result-head">
            <div class="scoreline"><span class="score">${escapeHTML(result.score)}</span><span class="scorelabel">AI visibility score · cited on ${escapeHTML(result.citedCount)}% of test queries</span></div>
            <span class="badge ${badge.cls}">${badge.label}</span>
          </div>
          <div class="metric-grid">${metrics}</div>
          ${leaderboard.length ? `<div class="donutwrap" data-donut="share"></div>` : ''}
          ${visibilityLeaderboard.length ? `<div class="donutwrap" data-donut="visibility"></div>` : ''}
          ${citedPages.length ? `<div class="citedpages">
            <div class="topic-label">TOP CITED PAGES</div>
            <div class="topic-sub">Real source pages the AI engines cited by name</div>
            ${citedPages.map(p => `
              <a class="citedpage-row" href="${escapeHTML(p.url)}" target="_blank" rel="noopener noreferrer">
                <img class="citedpage-favicon" src="https://www.google.com/s2/favicons?sz=64&domain=${escapeHTML(p.domain)}" alt="" onerror="this.style.visibility='hidden'">
                <div class="citedpage-info">
                  <div class="citedpage-title">${escapeHTML(p.title)}</div>
                  <div class="citedpage-domain">${escapeHTML(p.domain)}</div>
                </div>
                <div class="citedpage-stats">
                  <span class="citedpage-share">${escapeHTML(p.sharePct)}%</span>
                  <span class="citedpage-count">cited ${escapeHTML(p.count)}x · ${escapeHTML(p.engines.join(', '))}</span>
                </div>
              </a>`).join('')}
          </div>` : `<div class="citedpages-empty">No specific source pages were cited in this quick scan.</div>`}
          ${gaps.length ? `<div class="gaps"><h4>Gaps found</h4><ul>${gaps.map(g => `<li>${escapeHTML(g.note || g.area)}</li>`).join('')}</ul></div>` : ''}
          <div class="result-cta"><span>Want this checked weekly, automatically?</span><a class="btn primary" href="https://app.grayn.ai/signup">Start free →</a></div>
        </div>`;
      }

      function errorHTML(message) {
        return `<div class="scanmsg error">Something went wrong: ${escapeHTML(message || 'please try again.')}</div>`;
      }

      const SPINNER = '<span class="spinner" aria-hidden="true"></span>';

      // Draws one interactive donut (SVG ring + ranked list) into `container`
      // from `items` (leaderboard-shaped: {name, isTarget, [valueKey]}).
      // Hovering either a ring segment or a list row updates the center
      // label to that entry's own name/value — same interaction as the
      // reference dashboard's Share of Voice chart. `otherPct`, when given,
      // adds a trailing grey "Other" segment so the ring accounts for the
      // full 100% instead of just the top rows shown.
      function renderDonut(container, items, opts) {
        if (!container || !items || !items.length) { if (container) container.style.display = 'none'; return; }
        const { valueKey, title, sub, otherPct, brandLabel } = opts;
        const PALETTE = ['#146b4d', '#1f8a63', '#3aa87d', '#6ec09b', '#a3d4bd', '#cde3d6'];

        const rows = items.map((it, i) => ({
          name: it.isTarget ? (brandLabel || it.name) : it.name,
          value: it[valueKey] || 0,
          isTarget: !!it.isTarget,
          color: PALETTE[Math.min(i, PALETTE.length - 1)],
        }));
        if (otherPct && otherPct > 0.4) {
          rows.push({ name: 'Other', value: otherPct, isTarget: false, color: '#E4E9E3', muted: true });
        }

        const R = 45, CX = 60, CY = 60, SW = 16;
        const C = 2 * Math.PI * R;
        let cum = 0;
        const segs = rows.map(row => {
          const len = C * (Math.max(0, Math.min(100, row.value)) / 100);
          const seg = Object.assign({}, row, { offset: cum, len });
          cum += len;
          return seg;
        });

        container.style.display = '';
        container.innerHTML = `
          <div class="topic-label">${escapeHTML(title)}</div>
          ${sub ? `<div class="topic-sub">${escapeHTML(sub)}</div>` : ''}
          <div class="donut-body">
            <div class="donut-svg-wrap">
              <svg viewBox="0 0 120 120" class="donut-svg">
                <circle cx="${CX}" cy="${CY}" r="${R}" fill="none" stroke="#EDF1EC" stroke-width="${SW}"></circle>
                ${segs.map((s, i) => `<circle data-i="${i}" cx="${CX}" cy="${CY}" r="${R}" fill="none" stroke="${s.color}"
                  stroke-width="${SW}" stroke-dasharray="${s.len} ${Math.max(0, C - s.len)}" stroke-dashoffset="${-s.offset}"
                  transform="rotate(-90 ${CX} ${CY})" class="donut-seg"></circle>`).join('')}
              </svg>
              <div class="donut-center">
                <div class="donut-center-value">—</div>
                <div class="donut-center-label">—</div>
              </div>
            </div>
            <div class="donut-list">
              ${segs.map((s, i) => `<div class="donut-row${s.isTarget ? ' is-target' : ''}" data-i="${i}">
                <span class="donut-dot" style="background:${s.color}"></span>
                <span class="donut-row-name">${escapeHTML(s.name)}${s.isTarget ? ' <span class="toplist-you">you</span>' : ''}</span>
                <span class="donut-row-value">${escapeHTML(s.value)}%</span>
              </div>`).join('')}
            </div>
          </div>`;

        const centerVal = container.querySelector('.donut-center-value');
        const centerLabel = container.querySelector('.donut-center-label');
        function activate(i) {
          container.querySelectorAll('.donut-seg, .donut-row').forEach(el => el.classList.remove('active'));
          container.querySelectorAll(`[data-i="${i}"]`).forEach(el => el.classList.add('active'));
          centerVal.textContent = `${segs[i].value}%`;
          centerLabel.textContent = segs[i].name;
        }
        container.querySelectorAll('.donut-seg, .donut-row').forEach(el => {
          el.addEventListener('mouseenter', () => activate(Number(el.dataset.i)));
        });
        // Default focus: the checked brand's own segment, since that's what
        // a self-check tool's visitor actually came to see — not whichever
        // competitor happens to rank first.
        const initial = segs.findIndex(s => s.isTarget);
        activate(initial >= 0 ? initial : 0);
      }

      // Polls /public/audit/{jobId} every 2s until done/error, driving the
      // rail off the real progress checkpoints the backend actually reports
      // (15 = brand detected, 40 = test queries chosen, 90 = engines
      // queried, 100/done = scored). Gives up after ~2 minutes so a stuck
      // job can't poll forever.
      async function pollAudit(jobId, domainLabel) {
        const start = Date.now();
        const MAX_MS = 120000;
        let shownInsightsMsg = false;
        while (true) {
          if (Date.now() - start > MAX_MS) throw new Error('This is taking longer than expected — please try again.');
          const res = await fetch(`${API_BASE}/public/audit/${jobId}`);
          if (res.status === 404) throw new Error('Could not find that scan — please try again.');
          const data = await res.json();
          if (data.status === 'error') throw new Error(data.message || 'the scan failed.');
          if (data.status === 'done') return data.result;

          const progress = data.progress || 0;
          if (progress < 15) setRail(1);
          else if (progress < 90) {
            setRail(2);
            if (data.queriesTested && data.queriesTested.length) {
              resultContent.innerHTML = `<div class="scanmsg loading">${SPINNER}Testing what AI engines actually say for:</div><div class="engine-line">${data.queriesTested.map(q => `<span class="engine done"><i></i>${escapeHTML(q)}</span>`).join('')}</div>`;
            }
          } else {
            setRail(3);
            if (!shownInsightsMsg) {
              shownInsightsMsg = true;
              resultContent.innerHTML = `<div class="scanmsg loading">${SPINNER}Extracting insights from what we found…</div>`;
            }
          }

          await new Promise(res => setTimeout(res, 2000));
        }
      }

      // Runs a full brand audit for domain `d` and renders it into `target`
      // (defaults to the main result area; competitor-mode drill-ins pass
      // their own inline container). `market` is the country picked in the
      // form ("Global" or a specific country name) — passed straight
      // through to the backend so discovery and engine prompts bias toward
      // it, same as runDiscoverCompetitors below.
      async function runAudit(d, target, market) {
        target = target || resultContent;
        target.innerHTML = `<div class="scanmsg loading">${SPINNER}Reading the site and finding the questions buyers would actually ask…</div>`;
        const startRes = await fetch(`${API_BASE}/public/audit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ domain: d, competitors: [], variant: 'lpp3', country: market || 'Global' }),
        });
        if (!startRes.ok) throw new Error('could not start the scan.');
        const { jobId } = await startRes.json();
        const result = await pollAudit(jobId, d);
        target.innerHTML = auditResultHTML(d, result);
        renderDonut(target.querySelector('[data-donut="share"]'), result.leaderboard, {
          valueKey: 'sharePct', title: 'SHARE OF VOICE', sub: 'Each brand\'s slice of every mention across the test queries.',
          otherPct: result.otherSharePct, brandLabel: result.brandName || d,
        });
        renderDonut(target.querySelector('[data-donut="visibility"]'), result.visibilityLeaderboard, {
          valueKey: 'visibilityPct', title: 'AI VISIBILITY', sub: 'How often each brand was cited at all — brands can co-appear, so this doesn\'t sum to 100%.',
          brandLabel: result.brandName || d,
        });
        return result;
      }

      // "Check a competitor" — user still enters THEIR OWN domain; this
      // discovers who Grayn thinks their real competitors are (via
      // /v1/discover, the same discovery step onboarding uses, and the same
      // market bias "Check my brand" uses) and lets them drill into any one
      // competitor's own audit on demand, rather than auto-running (and
      // paying for) an audit per competitor up front.
      async function runDiscoverCompetitors(d, market) {
        resultContent.innerHTML = `<div class="scanmsg loading">${SPINNER}Reading the site and identifying real competitors…</div>`;
        setRail(1);
        const res = await fetch(`${API_BASE}/v1/discover`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: d, target_location: market || 'Global' }),
        });
        if (!res.ok) throw new Error('could not read that site.');
        const data = await res.json();
        setRail(3);
        const comps = (data.suggested_competitors || []).slice(0, 6);
        if (!comps.length) {
          resultContent.innerHTML = `<div class="scanmsg">Grayn read <b>${escapeHTML(d)}</b> (detected as <b>${escapeHTML(data.brand_name || d)}</b>) but couldn't confidently name competitors from the site alone.</div>`;
          return;
        }
        resultContent.innerHTML = `<div class="scanmsg">Detected <b>${escapeHTML(data.brand_name || d)}</b>. Here's who Grayn thinks you're up against:</div>
        <div class="result">
          <div class="complist">${comps.map((c, i) => {
            const dom = escapeHTML(c.domain || '');
            const aliases = c.aliases || [];
            return `
            <div class="complist-item" data-idx="${i}">
              ${dom ? `<img class="complist-favicon" src="https://www.google.com/s2/favicons?sz=64&domain=${dom}" alt="" onerror="this.style.visibility='hidden'">` : `<span class="complist-favicon complist-favicon-blank"></span>`}
              <div class="complist-info">
                ${dom
                ? `<a class="complist-name" href="https://${dom}" target="_blank" rel="noopener noreferrer">${escapeHTML(c.brand_name)}</a>`
                : `<span class="complist-name complist-name-plain">${escapeHTML(c.brand_name)}</span>`}
                <span class="complist-domain">${dom || 'domain not detected'}</span>
                <div class="complist-tooltip">
                  <strong>${escapeHTML(c.brand_name)}</strong>
                  ${dom ? `<span>${dom}</span>` : ''}
                  ${aliases.length ? `<span class="complist-aliases">Also known as: ${aliases.map(escapeHTML).join(', ')}</span>` : ''}
                  <span class="complist-tooltip-note">Named by AI discovery — not verified company data.</span>
                </div>
              </div>
            </div>`;
          }).join('')}</div>
          <div class="result-cta"><span>Want your own AI visibility tracked against all of them, weekly?</span><a class="btn primary" href="https://app.grayn.ai/signup">Start free →</a></div>
        </div>`;
      }

      form.addEventListener('submit', async e => {
        e.preventDefault();
        if (running) return;
        const d = clean(domain.value);
        if (!d) { domain.focus(); return; }
        const market = country ? country.value : 'Global';
        const cooldownKey = mode + ':' + d + ':' + market;
        if (onCooldown(cooldownKey)) {
          resultWrap.classList.add('open');
          resultContent.innerHTML = '<div class="scanmsg">You already checked this one recently — try again in a few minutes, or check a different site.</div>';
          reset.style.display = 'inline-block';
          return;
        }

        running = true;
        button.disabled = true; button.textContent = 'Checking…';
        rail.classList.add('on'); setRail(1);
        resultWrap.classList.add('open'); reset.style.display = 'none';

        try {
          if (mode === 'brand') await runAudit(d, null, market);
          else await runDiscoverCompetitors(d, market);
          markChecked(cooldownKey);
        } catch (err) {
          resultContent.innerHTML = errorHTML(err.message);
        } finally {
          button.disabled = false;
          button.textContent = mode === 'brand' ? 'Check my AI visibility →' : 'Check my AI visibility →';
          reset.style.display = 'inline-block';
          running = false;
        }
      });

      reset.onclick = () => { resultContent.innerHTML = ''; resultWrap.classList.remove('open'); rail.classList.remove('on'); reset.style.display = 'none'; setRail(0); domain.value = ''; domain.focus() };

      // Animate snapshot bars when visible.
      const board = document.getElementById('board');
      const barObs = new IntersectionObserver(entries => {
        if (entries[0].isIntersecting) {
          board.querySelectorAll('.bar i').forEach(i => i.style.width = i.dataset.width + '%');
          barObs.disconnect();
        }
      }, { threshold: .35 });
      barObs.observe(board);
    })();
