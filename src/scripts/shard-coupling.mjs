// SF2: class move and weapon transfer identities. HOST-AUDIT HA4 deleted the coupling census (lint/shard-coupling.json),
// which typed the retired in-engine shard sources.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import ts from '@typescript/typescript6';

const ROOT = resolve(import.meta.dirname, '..', '..');
/** Exact predecessor-proven class relocations; raw measured counts remain visible. */
export const CLASS_MOVE_LIST = 'lint/class-moves.json';

/** Hash each complete class body, including its heritage; import relocation does not alter its implementation. */
export function classMoveSites(text, filename, root = ROOT) {
  const source = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true), sites = [];
  const bindings = new Map(), locals = new Set();
  const moduleFile = module => {
    if (module.startsWith('.')) return relative(root, resolve(root, dirname(filename), module.replace(/\.js$/u, '') + (module.endsWith('.ts') ? '' : '.ts'))).replaceAll('\\', '/');
    const match = /^@wildshard\/(engine|game|sdk|sharddev)\/(.+)$/u.exec(module);
    if (match === null) return null;
    const pack = resolve(root, `src/${match[1]}/package.json`);
    const exported = existsSync(pack) ? JSON.parse(readFileSync(pack, 'utf8')).exports?.[`./${match[2]}`] : null;
    return typeof exported === 'string' ? `src/${match[1]}/${exported.replace(/^\.\//u, '')}` : `src/${match[1]}/${match[2]}.ts`;
  };
  const collect = node => {
    if (ts.isClassDeclaration(node) && node.name) locals.add(node.name.text);
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const bound = node.importClause?.namedBindings;
      if (bound && ts.isNamedImports(bound)) for (const item of bound.elements) bindings.set(item.name.text, moduleFile(node.moduleSpecifier.text));
    }
    ts.forEachChild(node, collect);
  }; collect(source);
  const visit = node => {
    if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
      const heritage = node.heritageClauses?.find(clause => clause.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]?.expression;
      const binding = heritage && ts.isIdentifier(heritage) ? heritage.text : null;
      sites.push({ hash: createHash('sha256').update(node.getText(source)).digest('hex'), name: node.name?.text ?? '<anonymous>',
        baseFile: binding === null ? null : locals.has(binding) ? filename : bindings.get(binding) ?? null,
        heritage: (node.heritageClauses ?? []).map(clause => clause.getText(source)).join(' ') });
    }
    ts.forEachChild(node, visit);
  };
  visit(source); return sites;
}
export const WEAPON_TRANSFER_LIST = 'lint/weapon-subclasses.json';
// Reviewed bootstrap for the two classes relocated by f6d18f088, not a wildcard or a new inheritance budget.
export const WEAPON_TRANSFER_BOOTSTRAP = {
  'src/shards/nalati-grasslands/weapons/Rifle.ts': { class: 'Rifle', from: 'src/kit/weapons/firearm/Rifle.ts', runtime: 'src/shards/nalati-grasslands/runtime/weapons/Rifle.ts', base: 'Weapon', owner: 'SF36' },
};
/** Entries may disappear; a site, class, source, destination, base or removal owner may never grow/change. */
export function compareWeaponTransfers(before, after) {
  const failures = [];
  for (const [file, item] of Object.entries(after)) {
    const previous = before[file];
    if (!previous) failures.push(`${WEAPON_TRANSFER_LIST}: new weapon transfer ${file}`);
    else if (Object.keys(item).length !== Object.keys(previous).length || Object.entries(item).some(([key, value]) => previous[key] !== value)) failures.push(`${WEAPON_TRANSFER_LIST}: immutable weapon transfer changed ${file}`);
  }
  return failures;
}
