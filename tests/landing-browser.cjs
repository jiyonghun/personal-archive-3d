const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const base = process.env.ARCHIVE_TEST_URL || 'http://127.0.0.1:18081/';
const demo = new URL('?demo=1', base).href;
const screenshots = process.env.LANDING_SCREENSHOTS;

async function capture(page, name) {
  if (!screenshots) return;
  fs.mkdirSync(screenshots, { recursive: true });
  await page.screenshot({ path: path.join(screenshots, name + '.png') });
}

async function checkIntro(page) {
  await page.locator('#intro').getByRole('heading', { name: '문득', exact: true }).waitFor();
  assert.match(await page.locator('#intro').innerText(), /기억나는 단어 하나로/);
  assert.equal(await page.locator('#enter-library').getAttribute('href'), '#library');
  await page.waitForFunction(() => scrollY === 0);
  const layout = await page.evaluate(() => ({
    libraryTop: document.querySelector('#library').getBoundingClientRect().top,
    height: innerHeight,
    bodyWidth: document.documentElement.scrollWidth,
    width: innerWidth,
    initialAppContent: [[0.02, 0.02], [0.5, 0.5], [0.95, 0.95]].some(([x, y]) => {
      const el = document.elementFromPoint(innerWidth * x, innerHeight * y);
      return Boolean(el?.closest('#library'));
    })
  }));
  assert.ok(layout.libraryTop >= layout.height - 1, 'Intro should occupy the initial viewport');
  assert.equal(layout.bodyWidth, layout.width, 'No horizontal overflow');
  assert.equal(layout.initialAppContent, false, 'App controls should start below the intro');
}

async function atLibrary(page) {
  await page.waitForFunction(() => {
    const top = document.querySelector('#library').getBoundingClientRect().top;
    const input = document.querySelector('#search').getBoundingClientRect();
    return Math.abs(top) <= 1 && input.top >= 0 && input.bottom <= innerHeight;
  });
}

async function wheelToBoundary(page, distance, side) {
  // Send the wheel outside the map, then let the native wheel gesture finish.
  await page.mouse.move(6, 24);
  await page.mouse.wheel(0, distance);
  await page.waitForTimeout(300);
  await page.waitForFunction(expectIntro => {
    const top = expectIntro ? scrollY : document.querySelector('#library').getBoundingClientRect().top;
    return Math.abs(top) <= 1;
  }, side === 'intro', { timeout: 4000 });
  // The next wheel must be a separate gesture, also after a smooth correction.
  await page.waitForTimeout(250);
}

async function checkWheelBoundary(page) {
  const originalSize = page.viewportSize();
  await page.setViewportSize({ width: originalSize.width, height: 600 });
  const height = await page.evaluate(() => innerHeight);
  await wheelToBoundary(page, Math.round(height * .17), 'intro');
  await wheelToBoundary(page, Math.round(height * .45), 'library');
  await wheelToBoundary(page, -Math.round(height * .18), 'library');
  await wheelToBoundary(page, -Math.round(height * .45), 'intro');

  // A strong gesture from the intro ends at the top even when the list is long.
  await wheelToBoundary(page, height, 'library');
  await page.locator('#list-view').click();
  await wheelToBoundary(page, -height, 'intro');
  await wheelToBoundary(page, height * 2, 'library');

  // The list has its own scrolling surface, and the page can scroll beside it.
  const libraryY = await page.evaluate(() => scrollY);
  const list = await page.locator('#list-panel').boundingBox();
  await page.mouse.move(list.x + 24, list.y + 70);
  await page.mouse.wheel(0, 180);
  await page.waitForFunction(() => document.querySelector('#list-panel').scrollTop > 100);
  await page.waitForTimeout(350);
  assert.equal(await page.evaluate(() => scrollY), libraryY);
  await page.mouse.move(6, 24);
  await page.mouse.wheel(0, 280);
  await page.waitForFunction(y => Math.abs(scrollY - y) <= 2, libraryY + 280);
  await page.waitForTimeout(300);
  assert.ok(Math.abs((await page.evaluate(() => scrollY)) - libraryY - 280) <= 2);
  await page.mouse.wheel(0, -100);
  await page.waitForFunction(y => Math.abs(scrollY - y) <= 2, libraryY + 180);
  await page.waitForTimeout(300);

  // The first gesture up from deeper content stops at the library header.
  await wheelToBoundary(page, -height * 2, 'library');
  await wheelToBoundary(page, -Math.round(height * .45), 'intro');
  await page.setViewportSize(originalSize);
}

async function checkMapWheel(page, topic) {
  const before = await page.evaluate(() => scrollY);
  const left = await topic.evaluate(label => label.style.left);
  const canvas = page.locator('#scene canvas');
  await canvas.hover({ position: { x: 28, y: 90 } });
  await page.mouse.wheel(0, -120);
  await page.waitForFunction(old => document.querySelector('#labels .cluster-label').style.left !== old, left);
  assert.equal(await page.evaluate(() => scrollY), before, 'Zooming the map leaves the page in place');
}

async function swipe(page, startY, endY) {
  const session = await page.context().newCDPSession(page);
  const point = y => [{ x: 6, y, id: 1 }];
  try {
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(startY) });
    for (let step = 1; step <= 8; step++) {
      const y = startY + (endY - startY) * step / 8;
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(y) });
      await page.waitForTimeout(25);
    }
    // Release from rest so the threshold is determined by the swipe rather than a fling.
    await page.waitForTimeout(150);
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await session.detach();
  }
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  });
  try {
    const errors = [];
    const desktop = await browser.newPage({ viewport: { width: 1360, height: 900 } });
    desktop.on('pageerror', e => errors.push(e.message));
    await desktop.goto(base);
    await checkIntro(desktop);
    await capture(desktop, 'desktop-intro');
    await desktop.keyboard.press('Tab');
    assert.equal(await desktop.evaluate(() => document.activeElement.id), 'enter-library');
    await desktop.keyboard.press('Enter');
    await atLibrary(desktop);
    assert.equal(await desktop.locator('.page-heading').isVisible(), false);
    assert.equal(await desktop.locator('#detail-panel').isVisible(), false);
    assert.equal(await desktop.locator('#map-title').innerText(), '나의 우주 지도');
    assert.deepEqual(await desktop.locator('[data-nav-section]').allTextContents(),
      ['나의 라이브러리', '주제별 공간', '개인 설정']);
    const libraryMenu = desktop.locator('[data-nav-section=library]');
    await libraryMenu.hover();
    await desktop.locator('#library-menu').waitFor();
    assert.equal(await desktop.locator('#library-menu button').count(), 6);
    await desktop.keyboard.press('Escape');
    assert.equal(await libraryMenu.getAttribute('aria-expanded'), 'false');
    await libraryMenu.press('ArrowDown');
    assert.equal(await desktop.evaluate(() => document.activeElement.dataset.view), 'space');
    await desktop.keyboard.press('Escape');
    await capture(desktop, 'desktop-library');

    await desktop.goto(demo);
    await checkIntro(desktop);
    await checkWheelBoundary(desktop);
    await desktop.keyboard.press('/');
    await atLibrary(desktop);
    assert.equal(await desktop.evaluate(() => document.activeElement.id), 'search');
    await desktop.locator('#space-view').click();
    const topic = desktop.locator('#labels .cluster-label').first();
    await topic.waitFor();
    const initialLeft = await topic.evaluate(label => label.style.left);
    await desktop.waitForFunction(left => document.querySelector('#labels .cluster-label').style.left !== left, initialLeft);
    await desktop.emulateMedia({ reducedMotion: 'reduce' });
    await desktop.locator('html.reduced-motion').waitFor();
    const stoppedLeft = await topic.evaluate(label => label.style.left);
    await desktop.waitForTimeout(300);
    assert.equal(await topic.evaluate(label => label.style.left), stoppedLeft, 'Reduce motion stops the orbit');
    await checkMapWheel(desktop, topic);
    const search = desktop.locator('#search');
    await search.press('Slash');
    assert.equal(await search.inputValue(), '/');
    await search.fill('지난번 저장한 브랜드 사례 찾아줘');
    await search.press('Enter');
    assert.match(await desktop.locator('#result-count').innerText(), /^3개/);
    await desktop.locator('#list-view').click();
    assert.equal(await desktop.locator('.result-row').count(), 3);
    await desktop.locator('#space-view').click();
    assert.ok(await desktop.locator('#space-panel').isVisible());
    assert.equal(await desktop.locator('#scene canvas').count(), 1);
    await desktop.locator('.write-main').click();
    await desktop.locator('#text-title').fill('한글');
    await desktop.locator('#text-title').press('Slash');
    assert.equal(await desktop.locator('#text-title').inputValue(), '한글/');
    await desktop.keyboard.press('Escape');
    await desktop.close();

    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    mobile.on('pageerror', e => errors.push(e.message));
    await mobile.goto(demo);
    await checkIntro(mobile);
    assert.ok((await mobile.locator('.add-main').boundingBox()).y >= 844);
    await capture(mobile, 'mobile-intro');
    await mobile.locator('#enter-library').tap();
    await atLibrary(mobile);
    await mobile.locator('.add-main').waitFor({ state: 'visible' });
    await capture(mobile, 'mobile-library');
    await swipe(mobile, 160, 300);
    await atLibrary(mobile);
    await swipe(mobile, 160, 590);
    await checkIntro(mobile);
    await swipe(mobile, 650, 210);
    await atLibrary(mobile);
    await mobile.locator('[data-nav-section=library]').tap();
    await mobile.locator('#library-menu [data-view="recent"]').tap();
    assert.equal(await mobile.locator('#page-title').innerText(), '최근 저장');
    await mobile.close();
    assert.deepEqual(errors, []);
    console.log('PASS: landing boundaries on wheel and touch, free list scroll, map zoom, keyboard search, mobile menu and reduced motion.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
