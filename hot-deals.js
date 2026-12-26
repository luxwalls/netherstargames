// NetherStar Games — GitHub Pages add-on.
// The GitHub Pages copy loads the older app.js, then this file.
// It adds the Hot Deals (GOAT) tab, deal alerts and the install button,
// using the same deals.js and pwa.js files as the Worker copy.

(() => {
  const dealState = {
    list: [],
    loaded: false,
    loading: false,
    entering: false,
    sig: '',
    storeFilter: 'all',
    minDiscount: 75,
    maxPrice: 20,
    sort: 'discount-desc',
  };
  const dealCards = new Map();

  function openDeals() {
    state.view = 'deals';
    $('login-view').hidden = true;
    $('library-view').hidden = true;
    $('freebies-view').hidden = true;
    $('deals-view').hidden = false;
    $('tab-library').classList.remove('active');
    $('tab-freebies').classList.remove('active');
    $('tab-deals').classList.add('active');
    ensureDeals();
    renderDeals();
    window.scrollTo(0, 0);
  }

  const baseSetView = window.setView;
  window.setView = function patchedSetView(view) {
    if (view === 'deals') {
      openDeals();
      return;
    }
    baseSetView(view);
    $('deals-view').hidden = true;
    $('tab-deals').classList.remove('active');
    if (state.view === 'login') $('login-view').hidden = false;
  };

  async function ensureDeals() {
    if (dealState.loading || dealState.loaded) return;
    await refreshDeals(false, false);
  }

  async function refreshDeals(force, silent) {
    if (dealState.loading) return;
    dealState.loading = true;
    $('deals-refresh').disabled = true;
    if (!silent) {
      $('deal-status').textContent = 'Scanning Steam, GOG and Epic for 75%+ GOAT deals...';
      renderDeals();
    }
    try {
      const list = await fetchGoatDeals(Boolean(force));
      dealState.list = list;
      dealState.loaded = true;
      dealState.entering = true;
      const fresh = window.NSAlerts ? NSAlerts.checkDeals(list) : [];
      $('deal-status').textContent = list.length
        ? `Found ${list.length} GOAT deals at 75%+ off and under $20. Updated ${new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}.`
        : 'No GOAT deals at 75%+ off and under $20 right now. Tap Refresh to check again.';
      if (fresh.length > 0 && !silent) toast(`New GOAT deal: ${fresh[0].title} — ${fresh[0].savingsPct}% off`, 'ok');
      if (!silent) playSfx(list.length ? 'success' : 'click');
      renderDeals();
    } catch (err) {
      if (!silent) {
        $('deal-status').textContent = err.message || 'Could not load deals.';
        playSfx('error');
      }
      if (dealState.loaded) renderDeals();
    } finally {
      dealState.loading = false;
      $('deals-refresh').disabled = false;
    }
  }

  function dealFiltered(step) {
    const f = dealState;
    return f.list.filter((d) => {
      if (step > 1 && f.storeFilter !== 'all' && d.storeKey !== f.storeFilter) return false;
      if (step > 2 && d.savingsPct < f.minDiscount) return false;
      if (step > 3 && d.price > f.maxPrice) return false;
      return true;
    });
  }

  function renderDealStats() {
    const list = dealState.list;
    const best = list.reduce((m, d) => Math.max(m, d.savingsPct), 0);
    const low = list.length ? Math.min(...list.map((d) => d.price)) : 0;
    const sig = JSON.stringify([list.length, best, Math.round(low * 100)]);
    if (sig === dealState.sig) return;
    dealState.sig = sig;

    const box = $('deal-stats');
    box.replaceChildren();
    const add = (label, value, opts = {}) => {
      const card = el('div', 'stat');
      card.appendChild(el('span', 'stat-label', label));
      const val = el('span', `stat-value${opts.tone ? ` ${opts.tone}` : ''}`);
      if (opts.money) animateValue(val, value, (v) => money(v));
      else if (opts.percent) animateValue(val, value, (v) => `${Math.round(v)}%`);
      else animateValue(val, value, (v) => String(Math.round(v)));
      card.appendChild(val);
      if (opts.sub) card.appendChild(el('span', 'stat-sub', opts.sub));
      box.appendChild(card);
    };
    add('GOAT deals live', list.length, { tone: 'gold', sub: list.length ? '75%+ off · under $20' : 'Nothing right now' });
    add('Biggest discount', best, { percent: true, tone: 'gold', sub: 'Best sale right now' });
    add('Lowest price', low, { money: true, tone: 'green', sub: 'Cheapest GOAT deal' });
    add('GOAT games watched', GOAT_GAMES.length, { sub: 'Hand-picked great titles' });
  }

  function renderDeals() {
    if (state.view !== 'deals') return;
    const f = dealState;
    renderDealStats();

    const base = dealFiltered(1);
    const counts = { all: base.length, steam: 0, gog: 0, epic: 0 };
    for (const d of base) counts[d.storeKey] = (counts[d.storeKey] || 0) + 1;
    buildChips($('deal-store-chips'), [
      { value: 'all', label: 'All stores', count: counts.all },
      { value: 'steam', label: 'Steam', count: counts.steam },
      { value: 'gog', label: 'GOG', count: counts.gog },
      { value: 'epic', label: 'Epic Games', count: counts.epic },
    ], f.storeFilter, (value) => {
      f.storeFilter = value;
      renderDeals();
    });

    const base2 = dealFiltered(2);
    buildChips($('deal-discount-chips'), [75, 85, 90, 93, 95].map((value) => ({
      value,
      label: `${value}%+ off`,
      count: base2.filter((d) => d.savingsPct >= value).length,
    })), f.minDiscount, (value) => {
      f.minDiscount = value;
      renderDeals();
    });

    const base3 = dealFiltered(3);
    buildChips($('deal-price-chips'), [5, 8, 15, 20].map((value) => ({
      value,
      label: `Under $${value}`,
      count: base3.filter((d) => d.price <= value).length,
    })), f.maxPrice, (value) => {
      f.maxPrice = value;
      renderDeals();
    });

    const grid = $('deal-grid');
    let list = dealFiltered(4);
    const byTitle = (a, b) => a.title.localeCompare(b.title);
    const sorters = {
      'discount-desc': (a, b) => b.savingsPct - a.savingsPct || a.price - b.price || byTitle(a, b),
      'price-asc': (a, b) => a.price - b.price || b.savingsPct - a.savingsPct || byTitle(a, b),
      'retail-desc': (a, b) => b.retail - a.retail || b.savingsPct - a.savingsPct || byTitle(a, b),
      title: byTitle,
    };
    list = list.slice().sort(sorters[f.sort] || sorters['discount-desc']);

    $('deal-empty').hidden = list.length > 0 || f.loading || !f.loaded;
    if (list.length === 0) {
      grid.replaceChildren();
      if (f.loading || !f.loaded) {
        const frag = document.createDocumentFragment();
        for (let i = 0; i < 6; i++) frag.appendChild(el('div', 'skeleton-card'));
        grid.appendChild(frag);
      }
      return;
    }

    const ids = new Set(list.map((d) => d.key));
    for (const key of [...dealCards.keys()]) if (!ids.has(key)) dealCards.delete(key);

    const animate = f.entering;
    const frag = document.createDocumentFragment();
    list.forEach((item, i) => {
      let card = dealCards.get(item.key);
      if (!card) {
        card = buildDealCard(item, i, animate);
        dealCards.set(item.key, card);
      }
      frag.appendChild(card);
    });
    grid.replaceChildren(frag);
    f.entering = false;
  }

  function buildDealCard(item, index, animate) {
    const card = el('article', `card${animate ? ' enter' : ''}`);
    if (animate) card.style.setProperty('--i', String(Math.min(index, 8)));

    const media = el('div', 'card-media');
    if (item.image) {
      const img = document.createElement('img');
      img.src = item.image;
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => { img.remove(); media.classList.add('no-img'); });
      media.appendChild(img);
    } else {
      media.classList.add('no-img');
    }
    media.appendChild(el('span', `badge badge-platform badge-${item.storeKey}`, PLATFORMS[item.storeKey].short));
    media.appendChild(el('span', 'badge badge-goat', 'GOAT'));
    media.appendChild(el('span', 'badge badge-sale', `-${item.savingsPct}%`));
    card.appendChild(media);

    const body = el('div', 'card-body');
    const title = el('h3', 'card-title', item.title);
    title.title = item.title;
    body.appendChild(title);

    const metaBits = [item.store];
    if (item.goatName && item.goatName !== item.title) metaBits.push('GOAT pick');
    body.appendChild(el('p', 'card-meta', metaBits.join(' · ')));

    const box = el('div', 'price-box');
    const row1 = el('div', 'price-row');
    row1.appendChild(el('span', 'price-label', 'OG price'));
    row1.appendChild(el('span', 'price-og strike', priceLabel(item.retail)));
    box.appendChild(row1);

    const row2 = el('div', 'price-row');
    row2.appendChild(el('span', 'price-label', 'Now'));
    row2.appendChild(el('span', 'price-now', priceLabel(item.price)));
    box.appendChild(row2);

    const save = el('p', 'deal-save', `You save ${money(Math.max(0, item.retail - item.price))} `);
    save.appendChild(el('strong', '', `(${item.savingsPct}% off)`));
    box.appendChild(save);

    if (item.dealUrl) {
      const link = document.createElement('a');
      link.className = 'price-link';
      link.href = item.dealUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.dataset.sfx = 'open';
      link.textContent = 'View store deal';
      box.appendChild(link);
    }
    body.appendChild(box);
    card.appendChild(body);
    return card;
  }

  function updateAlertsUi() {
    const on = window.NSAlerts ? NSAlerts.enabled : false;
    const btn = $('alerts-btn');
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.title = on ? 'Deal alerts: on' : 'Deal alerts: off';
    for (const id of ['deal-alert-btn', 'freebie-alert-btn']) {
      const b = $(id);
      if (b) b.textContent = on ? 'Turn off alerts' : 'Turn on alerts';
    }
    const stateEl = $('deal-alert-state');
    if (stateEl) {
      stateEl.textContent = on
        ? 'Alerts are on. You get a notification when a new GOAT deal or freebie appears.'
        : 'Alerts are off. Turn them on to get a phone notification when a new GOAT deal or freebie appears.';
    }
    document.querySelectorAll('.alerts-strip').forEach((strip) => strip.classList.toggle('on', on));
  }

  async function toggleAlerts() {
    if (!window.NSAlerts) return;
    try {
      if (NSAlerts.enabled) {
        NSAlerts.disable();
        playSfx('click');
        toast('Alerts are off.', 'ok');
      } else {
        await NSAlerts.enable();
        playSfx('toggle');
        toast('Alerts are on. You will get a notification for new GOAT deals and freebies.', 'ok');
        updateAlertsUi();
        silentRefresh();
        return;
      }
    } catch (err) {
      playSfx('error');
      toast(err.message || 'Could not turn on alerts.', 'error');
    }
    updateAlertsUi();
  }

  function silentRefresh() {
    if (!window.NSAlerts || !NSAlerts.enabled) return;
    refreshDeals(true, true);
    silentFreebieRefresh();
  }

  async function silentFreebieRefresh() {
    try {
      const list = await fetchFreebies(true);
      freebieState.list = list;
      freebieState.loaded = true;
      if (window.NSAlerts) NSAlerts.checkFreebies(list);
      if (state.view === 'freebies') renderFreebies();
    } catch { /* try again on the next check */ }
  }

  // Old app.js refreshes freebies without alerts. Check for new freebies after each refresh.
  const baseRefreshFreebies = window.refreshFreebies;
  window.refreshFreebies = async function patchedRefreshFreebies(force, silent) {
    if (silent) {
      await silentFreebieRefresh();
      return;
    }
    await baseRefreshFreebies(force);
    if (window.NSAlerts) NSAlerts.checkFreebies(freebieState.list || []);
  };

  function initHotDeals() {
    const eyebrow = document.querySelector('#deals-view .eyebrow');
    if (eyebrow) eyebrow.textContent = 'GOAT GAMES · 75%+ OFF · UNDER $20';
    const foot = document.querySelector('#deals-view .footnote');
    if (foot) foot.innerHTML = 'Only hand-picked GOAT titles are shown, like The Elder Scrolls, The Witcher 3, GTA, Red Dead Redemption 2 and Baldur\'s Gate 3. Deals must be 75% off or more and cost $20 or less. Prices are in US dollars and come from <a href="https://www.cheapshark.com" target="_blank" rel="noopener noreferrer">CheapShark</a>. Sales end at any time, so check the store page before you buy.';

    $('tab-deals').addEventListener('click', () => setView('deals'));
    $('alerts-btn').addEventListener('click', toggleAlerts);
    $('deal-alert-btn').addEventListener('click', toggleAlerts);
    $('freebie-alert-btn').addEventListener('click', toggleAlerts);
    $('install-btn').addEventListener('click', async () => {
      if (window.NSInstall && await NSInstall.install()) {
        playSfx('success');
        return;
      }
      toast('To install, open your browser menu and choose "Add to Home screen" or "Install app".', 'info');
    });
    $('deals-refresh').addEventListener('click', () => refreshDeals(true, false));
    $('deal-sort').addEventListener('change', (e) => {
      dealState.sort = e.target.value;
      renderDeals();
    });

    updateAlertsUi();
    if (window.NSInstall) NSInstall.update();
    if (window.NSAlerts) {
      NSAlerts.init().then(() => {
        updateAlertsUi();
        if (NSAlerts.enabled) silentRefresh();
      });
    }

    const requested = new URLSearchParams(location.search).get('view');
    if (requested === 'deals') setView('deals');

    setInterval(() => {
      if (window.NSAlerts && NSAlerts.enabled && !document.hidden) silentRefresh();
    }, 15 * 60 * 1000);
  }

  initHotDeals();
})();
