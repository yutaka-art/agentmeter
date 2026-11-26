import type { CliIO } from './context.js';

export type OutputFormat = 'text' | 'json';

export interface OutputOptions {
  readonly format: OutputFormat;
  readonly quiet: boolean;
  readonly verbose: boolean;
}

/** JSON mode prints exactly one document on stdout; progress always goes to stderr. */
export function emitJson(io: CliIO, document: unknown): void {
  io.stdout(`${JSON.stringify(document, null, 2)}\n`);
}

export function progress(io: CliIO, options: OutputOptions, message: string): void {
  if (!options.quiet) io.stderr(`${message}\n`);
}

/** Renders a plain text table (no colors, no external libraries). */
export function table(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length)));
  const line = (cells: readonly string[]) => cells.map((c, i) => c.padEnd(widths[i] ?? 0)).join('  ').trimEnd();
  return [line(headers), line(widths.map((w) => '-'.repeat(w))), ...rows.map(line)].join('\n') + '\n';
}

/** Neutralizes spreadsheet formula injection (AT 16) and quotes CSV fields. */
export function csvCell(value: string | number | null): string {
  if (value === null) return '';
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function csv(headers: readonly string[], rows: readonly (readonly (string | number | null)[])[]): string {
  return [headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\r\n') + '\r\n';
}

export const pct = (v: number | null): string => (v === null ? '-' : `${(v * 100).toFixed(1)}%`);
export const num = (v: number | null, digits = 0): string => (v === null ? '-' : v.toFixed(digits));
