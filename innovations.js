// NetherStar Games — Innovations tab.
// Adds a separate section for the things we build, like the HYPERDRIVE Neon Circuit
// game. The tab, the section and its styles are added here, so index.html and the
// store code stay as they are. Nothing here needs a store sign-in.

(() => {
  if (document.getElementById('innovations-view')) return;

  const DOWNLOAD_URL = 'https://github.com/luxwalls/netherstargames/releases/download/v1.0.0/HYPERDRIVE-Neon-Circuit.exe';
  const RELEASE_URL = 'https://github.com/luxwalls/netherstargames/releases/tag/v1.0.0';

  // ---------- styles ----------
  if (!document.querySelector('link[data-ns-innovations]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = './innovations.css';
    link.dataset.nsInnovations = '';
    document.head.appendChild(link);
  }

  // ---------- tab ----------
  const tabs = document.querySelector('.tabs');
  const tab = document.createElement('button');
  tab.className = 'tab';
  tab.id = 'tab-innovations';
  tab.type = 'button';
  tab.setAttribute('role', 'tab');
  tab.dataset.view = 'innovations';
  tab.textContent = 'Innovations';
  if (tabs) tabs.appendChild(tab);

  // ---------- section ----------
  const main = document.querySelector('main.wrap');
  const section = document.createElement('section');
  section.id = 'innovations-view';
  section.hidden = true;
  section.innerHTML = `
    <div class="section-head">
      <div>
        <p class="eyebrow">FROM THE NETHERSTAR LAB</p>
        <h2 class="title shine">Innovations</h2>
      </div>
      <a class="btn btn-ghost btn-small" href="${RELEASE_URL}" target="_blank" rel="noopener noreferrer">Release notes</a>
    </div>

    <article class="innov-card glass">
      <span class="innov-shot">
        <img src="./assets/hyperdrive-neon-circuit.jpg" alt="HYPERDRIVE Neon Circuit: a red sports car on a daylight race circuit" width="720" height="405" loading="lazy" decoding="async">
      </span>

      <div class="innov-body">
        <p class="innov-tag">PC GAME · WINDOWS</p>
        <h3 class="innov-title">HYPERDRIVE <span>Neon Circuit</span></h3>
        <p class="innov-desc">A 3D racing game. A real sports car model, daylight lighting, soft shadows and road reflections. Drive the circuit, hold Shift to boost, and try to beat your best lap.</p>

        <ul class="innov-points">
          <li>One single .exe file. No install and no internet needed.</li>
          <li>W A S D or the arrow keys to drive. Shift to boost. R to reset the car.</li>
          <li>1280 × 720 window. F11 for full screen.</li>
        </ul>

        <div class="innov-meta">
          <span class="innov-chip">Windows 10 / 11 · 64-bit</span>
          <span class="innov-chip">112 MB</span>
          <span class="innov-chip">Free</span>
          <span class="innov-chip">Version 1.0.0</span>
        </div>

        <div class="innov-actions">
          <a class="btn btn-primary" id="download-hyperdrive" href="${DOWNLOAD_URL}" target="_blank" rel="noopener noreferrer">Download for Windows (.exe)</a>
          <a class="btn btn-ghost btn-small" href="${RELEASE_URL}" target="_blank" rel="noopener noreferrer">Release page</a>
        </div>
        <p class="innov-note">The button downloads the 112 MB .exe from the v1.0.0 release page. The file is not signed. If Windows shows a SmartScreen warning, choose "More info" and then "Run anyway".</p>
      </div>
    </article>

    <p class="footnote">HYPERDRIVE Neon Circuit uses the Ferrari 458 Italia model by vicent091036 (CC BY 4.0) and CC0 textures from Poly Haven. It is not affiliated with Ferrari. Built with three.js and Electron.</p>
  `;
  if (main) main.appendChild(section);

  // ---------- view switching ----------
  const OTHER_SECTIONS = ['login-view', 'library-view', 'freebies-view', 'deals-view'];

  function openInnovations() {
    for (const id of OTHER_SECTIONS) {
      const el = document.getElementById(id);
      if (el) el.hidden = true;
    }
    section.hidden = false;
    document.querySelectorAll('.tabs .tab').forEach((t) => {
      t.classList.toggle('active', t.id === 'tab-innovations');
    });
    window.scrollTo(0, 0);
  }

  function closeInnovations() {
    section.hidden = true;
    tab.classList.remove('active');
  }

  // Capture phase, so this runs before the library and hot-deals tab handlers.
  document.addEventListener('click', (event) => {
    const clicked = event.target.closest ? event.target.closest('.tab') : null;
    if (!clicked) return;
    if (clicked.id === 'tab-innovations') openInnovations();
    else closeInnovations();
  }, true);

  const brand = document.getElementById('brand-link');
  if (brand) brand.addEventListener('click', closeInnovations);

  // Deep link: ?view=innovations
  const requested = new URLSearchParams(location.search).get('view');
  if (requested === 'innovations') openInnovations();
})();
