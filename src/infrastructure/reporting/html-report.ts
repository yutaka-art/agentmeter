import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ReportViewModel } from './view-model.js';

export interface DashboardAssets {
  readonly script: string;
  readonly styles: string;
}

export async function loadDashboardAssets(templatesDir: string): Promise<DashboardAssets> {
  const [script, styles] = await Promise.all([readFile(join(templatesDir, 'dashboard', 'app.js'), 'utf8'), readFile(join(templatesDir, 'dashboard', 'styles.css'), 'utf8')]);
  return { script, styles };
}

/** JSON safe to embed inside <script type="application/json">: no `<`, `>`, `&`, U+2028 / U+2029. */
export function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
    .replaceAll(' ', '\\u2028')
    .replaceAll(' ', '\\u2029');
}

const escapeText = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/**
 * Single self-contained HTML file. The Content-Security-Policy forbids every network fetch
 * (default-src 'none'), allows only the embedded script (by hash) and inline styles, and
 * disallows forms, frames and base URIs. No external CDN, font or telemetry.
 */
export function renderHtmlReport(model: ReportViewModel, assets: DashboardAssets): string {
  const scriptHash = createHash('sha256').update(assets.script, 'utf8').digest('base64');
  const csp = [
    "default-src 'none'",
    `script-src 'sha256-${scriptHash}'`,
    "style-src 'unsafe-inline'",
    "img-src 'none'",
    "connect-src 'none'",
    "font-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ].join('; ');
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${csp}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="referrer" content="no-referrer">',
    `<title>${escapeText(`AgentMeter report — ${model.experiment.experimentId}`)}</title>`,
    `<style>${assets.styles}</style>`,
    '</head>',
    '<body>',
    '<noscript>This offline report needs JavaScript enabled to render its views. No network access is used.</noscript>',
    '<div id="app"></div>',
    `<script type="application/json" id="agentmeter-data">${safeJson(model)}</script>`,
    `<script>${assets.script}</script>`,
    '</body>',
    '</html>',
    '',
  ].join('\n');
}
