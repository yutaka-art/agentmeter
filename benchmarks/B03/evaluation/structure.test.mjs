import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// Structural checks (trusted). The TypeScript compiler comes from the evaluator image, never from the candidate.
const ts = createRequire(import.meta.url)('/opt/agentmeter-evaluator/node_modules/typescript');
const SOURCE_PATH = new URL('../src/task-service.ts', import.meta.url);
const source = ts.createSourceFile('task-service.ts', readFileSync(SOURCE_PATH, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

/** Top-level function-like declarations by name: function declarations and const arrow / function expressions. */
function declarations() {
  const found = new Map();
  const add = (name, entry) => found.set(name, [...(found.get(name) ?? []), entry]);
  for (const statement of source.statements) {
    const exported = (statement.modifiers ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      add(statement.name.text, { node: statement, body: statement.body, exported });
    } else if (ts.isVariableStatement(statement)) {
      for (const d of statement.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer))) {
          add(d.name.text, { node: d.initializer, body: d.initializer.body, exported });
        }
      }
    }
  }
  return found;
}

function callsIdentifier(node, name) {
  let hit = false;
  const visit = (n) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === name) hit = true;
    if (!hit) ts.forEachChild(n, visit);
  };
  if (node) visit(node);
  return hit;
}

function within(node, container) {
  return container !== undefined && node.pos >= container.pos && node.end <= container.end;
}

test('filterTasks is declared once and exported', () => {
  const filter = declarations().get('filterTasks') ?? [];
  assert.equal(filter.length, 1, 'exactly one filterTasks declaration');
  assert.equal(filter[0].exported, true, 'filterTasks must be exported');
});

test('listTasks calls filterTasks', () => {
  const list = declarations().get('listTasks') ?? [];
  assert.equal(list.length, 1);
  assert.ok(callsIdentifier(list[0].body, 'filterTasks'));
});

test('countTasks calls filterTasks', () => {
  const count = declarations().get('countTasks') ?? [];
  assert.equal(count.length, 1);
  assert.ok(callsIdentifier(count[0].body, 'filterTasks'));
});

test('no duplicated filtering outside filterTasks', () => {
  const filterNode = (declarations().get('filterTasks') ?? [])[0]?.node;
  const outside = [];
  const visit = (n) => {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'filter' && !within(n, filterNode)) {
      outside.push(source.getLineAndCharacterOfPosition(n.getStart()).line + 1);
    }
    ts.forEachChild(n, visit);
  };
  visit(source);
  assert.deepEqual(outside, [], `.filter( calls outside filterTasks at lines ${outside.join(', ')}`);
});
