import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';

const pages = [
  '/Frontend/Dashboard/dashboard.html',
  '/Frontend/simulationSetup/simulation.html',
  '/Frontend/GIS/gis.html',
  '/Frontend/Live%20Simulation/live-simulation.html',
  '/Frontend/results.html',
  '/Frontend/comparison.html',
  '/Frontend/about.html',
  '/Frontend/settings.html',
];

export async function reviewUI({call, evaluate, waitFor, baseUrl, out}) {
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  function ready(path, condition = 'true') {
    const pageReady = {
      [pages[1]]: "document.getElementById('mapLegend')?.hidden === false",
      [pages[2]]: "document.getElementById('gisFit')?.disabled === false",
    };
    return waitFor(`location.pathname === ${JSON.stringify(path)} && document.readyState === 'complete'
      && (${condition}) && (${pageReady[path] ?? 'true'})`);
  }
  const enhanced = "document.body.classList.contains('nav-enhanced')";
  let visit = 0;
  async function go(path, condition = enhanced) {
    const url = new URL(path, baseUrl);
    url.searchParams.set('ui-review', ++visit);
    await call('Page.navigate', {url: url.href});
    await ready(path, `location.search === ${JSON.stringify(url.search)} && (${condition})`);
  }
  async function reload(path) {
    const started = await evaluate('performance.timeOrigin');
    await call('Page.reload');
    await ready(path, `performance.timeOrigin !== ${started} && ${enhanced}`);
  }
  async function shot(filename) {
    const {data} = await call('Page.captureScreenshot', {format: 'png'});
    writeFileSync(new URL(filename, out), Buffer.from(data, 'base64'));
  }
  async function verifySidebar(path, mobile) {
    const state = await evaluate(`(() => {
      const sidebar = document.getElementById('sidebar');
      const link = sidebar.querySelector('a[aria-current=page]');
      const menu = document.querySelector('.menu-toggle');
      return {
        links: [...sidebar.querySelectorAll('nav a')].map(a => a.pathname),
        active: [...sidebar.querySelectorAll('a[aria-current=page]')].map(a => a.pathname),
        icons: sidebar.querySelectorAll('svg.lucide').length,
        activeColor: getComputedStyle(link).backgroundColor,
        menuShown: menu.getClientRects().length > 0,
        menuIcon: Boolean(menu.querySelector('svg.lucide')),
        menuOpen: menu.getAttribute('aria-expanded'),
        css: [...document.querySelectorAll('link[rel=stylesheet]')].every(link => link.sheet),
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    })()`);
    assert.deepEqual(state.links, pages, path);
    assert.deepEqual(state.active, [path], path);
    assert.equal(state.icons, 9, path);
    assert.notEqual(state.activeColor, 'rgba(0, 0, 0, 0)', path);
    // GIS also has a desktop toggle to give the map the full window width.
    const desktopGIS = !mobile && path === pages[2];
    assert.equal(state.menuShown, mobile || desktopGIS, path);
    assert.equal(state.menuIcon, true, path);
    assert.equal(state.menuOpen, String(desktopGIS), path);
    assert.ok(state.css, path);
    assert.ok(state.overflow <= 1, `${path} overflows by ${state.overflow}px`);
    if (mobile) {
      await waitFor("document.getElementById('sidebar').getBoundingClientRect().right <= 1");
      assert.ok(await evaluate("document.getElementById('sidebar').inert"));
      await click('.menu-toggle');
      await waitFor("document.getElementById('sidebar').getBoundingClientRect().left >= -1");
      assert.equal(await evaluate("document.activeElement.getAttribute('aria-current')"), 'page');
    } else {
      // PR #35 switched desktop navigation to the 84px icon rail.
      assert.ok(await evaluate(`(() => {
        const sidebar = document.getElementById('sidebar');
        const box = sidebar.getBoundingClientRect();
        return box.left === 0 && box.width === 84 && [...sidebar.querySelectorAll('nav a')].every(link => {
          const icon = link.querySelector('svg').getBoundingClientRect();
          return link.getAttribute('aria-label') && icon.width > 0 && icon.left >= box.left && icon.right <= box.right;
        });
      })()`), path);
      if (desktopGIS) {
        const width = await evaluate("document.querySelector('#map canvas').clientWidth");
        await click('.menu-toggle');
        await waitFor("document.querySelector('#map canvas').clientWidth === innerWidth");
        assert.equal(await evaluate("document.querySelector('.menu-toggle').getAttribute('aria-expanded')"), 'false');
        await click('.menu-toggle');
        await waitFor(`document.querySelector('#map canvas').clientWidth === ${width}`);
        assert.equal(await evaluate("document.querySelector('#map canvas').clientHeight"), await evaluate('innerHeight'));
      }
    }
  }

  const results = [];
  for (const [width, height, mobile] of [[1440, 900, false], [390, 844, true]]) {
    await call('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile});
    for (const [index, path] of pages.entries()) {
      await go(path);
      await verifySidebar(path, mobile);
      // The mobile Results header reserves this space for the run stamp.
      if (mobile && path === pages[4]) {
        await click('.nav-backdrop');
        assert.equal(await evaluate("document.querySelector('.results-top-meta .project-menu').getClientRects().length"), 0);
      } else if (index < 6) {
        if (mobile) await click('.nav-backdrop');
        await evaluate("document.querySelector('.project-menu summary').focus()");
        await click('.project-menu summary');
        assert.ok(await evaluate("document.querySelector('.project-menu').open"));
        await call('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27});
        await call('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27});
        const afterEscape = await evaluate("({open: document.querySelector('.project-menu').open, focused: document.activeElement.matches('.project-menu summary')})");
        assert.deepEqual(afterEscape, {open: false, focused: true}, path + ' at ' + width);
      }
      await reload(path);
      await verifySidebar(path, mobile);
      if (path === pages[0] || path === pages[7]) await shot(`ui-${index}-${width}.png`);
    }
    for (const path of pages) {
      if (mobile && await evaluate("document.getElementById('sidebar').inert")) {
        await click('.menu-toggle');
        await waitFor("document.getElementById('sidebar').getBoundingClientRect().left >= -1");
      }
      await click(`.sidebar nav a[href="${path}"]`);
      await ready(path, enhanced);
    }
    results.push({width, height, directLoads: pages.length, reloads: pages.length, linksFollowed: pages.length});
  }

  await go(pages[7]);
  await click('[data-accent-option=lavender]');
  await click('[data-theme-option=light]');
  await click('#reducedMotion');
  assert.equal(await evaluate("document.getElementById('settingsStatus').textContent"), 'Preferences saved.');
  await reload(pages[7]);
  assert.ok(await evaluate("document.querySelector('[data-theme-option=light][aria-pressed=true]') && document.getElementById('reducedMotion').checked"));
  for (const path of pages) {
    await go(path);
    await waitFor("document.documentElement.dataset.accent === 'lavender' && getComputedStyle(document.body).backgroundColor === 'rgb(243, 247, 248)'");
    const style = await evaluate(`({
      scheme: getComputedStyle(document.documentElement).colorScheme,
      body: getComputedStyle(document.body).backgroundColor,
      transition: getComputedStyle(document.querySelector('.sidebar nav a')).transitionDuration,
      motion: document.documentElement.dataset.motion,
    })`);
    assert.equal(style.scheme, 'light', path);
    assert.equal(style.body, 'rgb(243, 247, 248)', path);
    assert.ok(style.transition.split(', ').every(value => parseFloat(value) < 0.001), path);
    assert.equal(style.motion, 'reduced', path);
  }
  await shot('ui-settings-light-mobile.png');
  await click('[data-theme-option=dark]');
  await click('#reducedMotion');
  assert.deepEqual(await evaluate('window.ReliefSimPreferences.read()'), {theme: 'dark', accent: 'lavender', reducedMotion: false});

  await click('.menu-toggle');
  await call('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27});
  assert.equal(await evaluate("document.activeElement.className"), 'menu-toggle');
  assert.ok(await evaluate("document.getElementById('sidebar').inert"));
  await click('.menu-toggle');
  await click('.nav-backdrop');
  assert.ok(await evaluate("document.getElementById('sidebar').inert"));

  // PR #19 rendered an empty sidebar when this asset was unavailable.
  await call('Network.setBlockedURLs', {urls: ['https://*', new URL('/Frontend/shared.js', baseUrl).href]});
  await go(pages[6], 'true');
  assert.ok(await evaluate("!window.ReliefSimPreferences && document.querySelectorAll('.sidebar nav a').length === 8"));
  assert.ok(await evaluate("document.getElementById('sidebar').getBoundingClientRect().right > 200"));
  await click(`.sidebar nav a[href="${pages[0]}"]`);
  await ready(pages[0]);

  return {viewports: results, preferences: 'saved and applied on all eight pages', staticNavigation: 'passed'};
}
