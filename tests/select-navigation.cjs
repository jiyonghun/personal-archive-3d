// Exercise the same disclosure menus on desktop and touch layouts.
module.exports = async function selectNavigation(page, section, item) {
  const trigger = page.locator('[data-nav-section="' + section + '"]');
  if (await trigger.getAttribute('aria-expanded') !== 'true') {
    await trigger.click();
  }
  const panel = await trigger.getAttribute('aria-controls');
  await page.locator('#' + panel).locator(item).first().click();
};
