import { expect, test } from '@playwright/test';

test('import, change a type, and generate a report', async ({ page }) => {
  await page.goto('/');
  await page.locator('.dropzone input[type=file]').setInputFiles('fixtures/surveys/forms-scale.csv');
  await expect(page.locator('.work-meta')).toContainText('forms-scale.csv');

  await expect(page.getByText('1 列题型待确认')).toBeVisible();
  await page.getByText('1 列题型待确认').click();
  await page.getByRole('button', { name: '全部按建议应用' }).click();
  await expect(page.getByText(/列题型待确认/)).toHaveCount(0);

  const happySelect = page.getByRole('combobox', { name: 'How happy are you with the service? 的题型' });
  await expect(happySelect).toHaveValue('scale');

  await page.getByRole('button', { name: '生成报告' }).click();
  await expect(page.locator('.report-wrap')).toBeVisible();
  await expect(page.locator('.r-sec').first()).toBeVisible();
  await expect(page.locator('.report-wrap')).toContainText('How happy are you');
});


test('exclude unfinished Qualtrics responses', async ({ page }) => {
  await page.goto('/');
  await page.locator('.dropzone input[type=file]').setInputFiles('fixtures/surveys/qualtrics-matrix-variant.csv');
  await expect(page.locator('.work-meta')).toContainText('qualtrics-matrix-variant.csv');
  const toggle = page.getByLabel(/排除 Finished=0/);
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(page.locator('.work-meta')).toContainText('1 份有效');
});
