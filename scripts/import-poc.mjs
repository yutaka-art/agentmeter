// Imports a PoC v0.1.0 results directory into agentmeter-results/ (origin: imported-poc).
//   npm run build && node scripts/import-poc.mjs <path-to-poc-results/<run-id>> [--results-dir <dir>]
// Offline. Nothing the PoC did not record is invented; warnings list what was missing.
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

const root = resolve(import.meta.dirname, '..');
const dist = (p) => new URL(`file:///${resolve(root, 'dist', p).replaceAll('\\', '/')}`).href;
const { importPocExperiment } = await import(dist('infrastructure/storage/poc-importer.js'));
const { FileResultRepository } = await import(dist('infrastructure/storage/file-result-repository.js'));
const { SchemaValidator, loadSchemaSet } = await import(dist('infrastructure/storage/schema-validator.js'));

const { values, positionals } = parseArgs({ allowPositionals: true, options: { 'results-dir': { type: 'string' } }, strict: true });
if (positionals.length !== 1) {
  console.error('Usage: node scripts/import-poc.mjs <poc-results-dir> [--results-dir <dir>]');
  process.exit(2);
}
const importedAt = new Date().toISOString();
const { records, artifacts, warnings } = await importPocExperiment(resolve(positionals[0]), { importedAt });
const repository = new FileResultRepository(resolve(values['results-dir'] ?? 'agentmeter-results'), new SchemaValidator(await loadSchemaSet(resolve(root, 'schemas'))));
await repository.createExperiment(records, {
  kind: 'agentmeter.progress', schemaVersion: 1, experimentId: records.manifest.experimentId, updatedAt: importedAt,
  status: records.manifest.status, plannedTrials: records.plan.trials.length, completedTrialIds: records.trials.map((t) => t.result.trialId), abortReason: null,
});
for (const trial of records.trials) await repository.saveTrial(records.manifest.experimentId, trial, artifacts.get(trial.result.trialId) ?? []);
const loaded = await repository.load(records.manifest.experimentId);
console.log(JSON.stringify({ experimentId: records.manifest.experimentId, status: records.manifest.status, trials: records.trials.length, warnings, reloadIssues: loaded.issues }, null, 2));
process.exit(loaded.issues.length === 0 ? 0 : 1);
