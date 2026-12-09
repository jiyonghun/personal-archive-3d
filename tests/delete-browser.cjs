// Run against a disposable archive via ARCHIVE_TEST_URL.
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {chromium} = require('playwright');

async function main() {
  const url = new URL(process.env.ARCHIVE_TEST_URL);
  assert.ok(url.hostname === '127.0.0.1' && url.port && !['8080', '18081'].includes(url.port),
    'Use a separate local QA archive for this test.');
  const tag = '삭제검증' + randomUUID().slice(0, 8);
  const targetName = tag + ' <초안 & 수정>.md';
  const otherName = tag + ' 보관.md';
  const browser = await chromium.launch({executablePath: process.env.CHROME_PATH,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
  try {
    const page = await browser.newPage({viewport: {width: 1440, height: 980}, reducedMotion: 'reduce'});
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(new URL('/#library', url).href);
    await page.locator('.add-main').click();
    await page.locator('#upload-ai').uncheck();
    await page.locator('#file-input').setInputFiles([targetName, otherName].map(name => ({
      name, mimeType: 'text/markdown', buffer: Buffer.from(tag + ' 본문')
    })));
    const job = name => page.locator('.job-record').filter({hasText: name});
    await job(targetName).getByText('검색 가능', {exact: true}).waitFor();
    await job(otherName).getByText('검색 가능', {exact: true}).waitFor();
    const targetId = await job(targetName).getAttribute('data-job-id');
    const otherId = await job(otherName).getAttribute('data-job-id');
    const row = id => page.locator('#list-panel .result-row[data-doc="' + id + '"]');
    const docPath = '/api/documents/' + targetId;
    const deletes = [];
    await page.route('**/api/documents/**', async route => {
      if (route.request().method() === 'DELETE') {
        const path = new URL(route.request().url()).pathname;
        deletes.push(path);
        if (path !== docPath) return route.abort();
      }
      return route.continue();
    });

    await page.locator('#search').fill(tag);
    await page.locator('#search').press('Enter');
    await page.locator('#list-view').click();
    await row(targetId).click();
    const remove = page.locator('#detail-panel').getByRole('button', {name: '자료 삭제', exact: true});
    const dialog = page.locator('#modal');
    await remove.click();
    assert.ok((await dialog.innerText()).includes(targetName));
    await dialog.getByRole('button', {name: '취소', exact: true}).click();
    await dialog.waitFor({state: 'hidden'});
    assert.deepEqual(deletes, []);
    assert.ok((await page.request.get(new URL(docPath, url).href)).ok());
    await remove.click();
    assert.ok((await dialog.innerText()).includes(targetName));
    const deleted = page.waitForResponse(response => response.request().method() === 'DELETE' &&
      new URL(response.url()).pathname === docPath);
    await dialog.getByRole('button', {name: '영구 삭제', exact: true}).click();
    assert.ok((await deleted).ok());
    await dialog.waitFor({state: 'hidden'});
    await row(targetId).waitFor({state: 'detached'});
    await row(otherId).waitFor();
    assert.equal(await page.locator('#search').inputValue(), tag);
    assert.equal(await remove.count(), 0);
    assert.deepEqual(deletes, [docPath]);
    await page.locator('#space-view').click();
    await page.locator('#cards [data-doc="' + otherId + '"]').waitFor();
    assert.equal(await page.locator('#cards [data-doc="' + targetId + '"]').count(), 0);
    await page.reload();
    await row(otherId).waitFor({state: 'attached'});
    await page.locator('#list-view').click();
    await row(otherId).waitFor();
    assert.equal(await row(targetId).count(), 0);
    assert.equal((await page.request.get(new URL(docPath + '/original', url).href)).status(), 404);
    assert.deepEqual(errors, []);
    console.log('PASS: named confirmation, cancel, single deletion, filtered list, map, reload and original download');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
