import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Papa from 'papaparse';
import { chromium } from '@playwright/test';

const PORT = 5181;
const BASE = `http://127.0.0.1:${PORT}`;
const LIMITS = { load: 20_000, diagnostics: 10_000, report: 10_000, pdf: 90_000 };
const file = join(tmpdir(), 'readout-bench-20k.csv');

function makeFixture() {
  const rows = Papa.parse(readFileSync('public/demo-survey.csv', 'utf8').replace(/^\ufeff/, ''), { skipEmptyLines: true }).data;
  const header = rows[0];
  const body = rows.slice(1);
  const out = [];
  for (let i = 0; i < 20_000; i++) out.push(body[i % body.length]);
  writeFileSync(file, Papa.unparse([header, ...out]));
}

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(BASE);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('dev server did not start');
}

makeFixture();
const server = spawn('npm', ['run', 'dev', '--', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore' });
let browser;
try {
  await waitForServer();
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  const runs = Number(process.env.BENCH_RUNS ?? 3);
  const samples = [];
  for (let r = 0; r < runs; r++) {
    await page.goto(BASE);
    const t0 = Date.now();
    await page.locator('.dropzone input[type=file]').setInputFiles(file);
    await page.waitForFunction(() => document.querySelector('.work-meta')?.textContent?.includes('20000'));
    const load = Date.now() - t0;

    const t1 = Date.now();
    await page.getByRole('button', { name: '数据诊断' }).click();
    await page.waitForSelector('.page-title');
    const diagnostics = Date.now() - t1;

    await page.getByRole('button', { name: '工作台' }).click();
    const t2 = Date.now();
    await page.getByRole('button', { name: '生成报告' }).click();
    await page.waitForSelector('.report-wrap');
    const report = Date.now() - t2;

    const t3 = Date.now();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: '下载 PDF' }).click();
    const dl = await download;
    const pdf = Date.now() - t3;
    await dl.saveAs(join(tmpdir(), `readout-bench-20k-${r}.pdf`));
    samples.push({ load, diagnostics, report, pdf });
  }

  const median = (xs) => {
    const s = [...xs].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const results = Object.fromEntries(Object.keys(LIMITS).map((k) => [k, median(samples.map((x) => x[k]))]));
  console.log(JSON.stringify({ samples, median: results, limits: LIMITS }, null, 2));
  const failed = Object.entries(results).filter(([k, v]) => v > LIMITS[k]);
  if (failed.length) {
    console.error('over limit:', failed.map(([k, v]) => `${k}=${v}ms > ${LIMITS[k]}ms`).join(', '));
    process.exitCode = 1;
  }
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
