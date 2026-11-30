import { expect, test } from '@playwright/test';

test('unified data page confirms missing codes without a modal', async ({ page }) => {
  await page.goto('/');
  await page.locator('.dropzone input[type=file]').setInputFiles('fixtures/surveys/op-like-missing.csv');
  await expect(page.locator('.work-meta')).toContainText('op-like-missing.csv');
  await expect(page.locator('.modal')).toHaveCount(0);

  await page.getByRole('button', { name: '数据', exact: true }).click();
  await expect(page.locator('.data-page')).toBeVisible();
  await expect(page.getByText('疑似未答码')).toBeVisible();
  await page.getByRole('button', { name: '应用' }).first().click();

  await page.locator('.data-table tbody tr').first().click();
  await expect(page.locator('.data-inspector select')).toHaveValue('scale');

  await page.getByRole('tab', { name: /^题组/ }).click();
  await expect(page.getByRole('button', { name: '创建题组' })).toBeVisible();
  await page.getByRole('button', { name: '创建题组' }).click();
  const groupInput = page.locator('.data-group-input').first();
  await expect(groupInput).toHaveValue('Q1–Q4');
  await groupInput.fill('改名后的题组');
  await expect(groupInput).toHaveValue('改名后的题组');

  await page.getByRole('tab', { name: /^列/ }).click();
  await page.getByLabel('选择 Q1').check();
  await page.getByLabel('选择 Q3').check();
  await page.getByRole('tab', { name: /^题组/ }).click();
  await page.getByLabel('新题组名').fill('自选题组');
  await page.getByRole('button', { name: '合并 2 列' }).click();
  await expect(page.locator('.data-group-input').first()).toHaveValue('自选题组');

  await page.getByRole('tab', { name: /^列/ }).click();
  await page.locator('.data-table tbody tr').filter({ hasText: 'Q1' }).first().click();
  await page.getByLabel('Q1 的值标签').fill('1=低; 5=高');

  await page.getByRole('button', { name: '生成报告' }).click();
  await expect(page.locator('.report-wrap')).toBeVisible();
  await expect(page.getByRole('heading', { name: '数据语义与处理' })).toBeVisible();
  await expect(page.locator('#r-semantics')).toContainText('自选题组');
  await expect(page.locator('#r-semantics')).toContainText('值标签');
});
