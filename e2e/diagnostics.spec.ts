import { expect, test } from '@playwright/test';

test('diagnostics sidebar jumps to a section', async ({ page }) => {
  await page.goto('/');
  await page.locator('.dropzone input[type=file]').setInputFiles('fixtures/surveys/forms-scale.csv');
  await page.getByRole('button', { name: '数据诊断', exact: true }).click();
  await expect(page.locator('.diagnostics-nav')).toBeVisible();
  await page.locator('.diagnostics-nav button').filter({ hasText: '缺失' }).click();
  await expect(page.locator('.diagnostics-nav button.active')).toContainText('缺失');
});
