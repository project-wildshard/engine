// HOST-AUDIT HA13 (lane ha13-3): a shard's named-place binding is its `world.sets` row's optional `bind` (format 0.118).
// It installs as the binding feature with no `world.bind-sets` plan row, as mover views install the movers
// (`withMoverViews`); a plan that still names the row keeps its own. Read loosely: the engine pins a format whose sets
// row has no `bind`. Once the format deletes the kind, the row is the engine's own.
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';

type BindRow = Extract<ClientFeatureRow, { kind: 'world.bind-sets' }>;

/** The plan's rows, with the binding row its sets' `bind` stands; a bind beside a binding row, or two, is refused. */
export function withSetBindings<Row extends ClientFeatureRow>(features: readonly Row[]): readonly (Row | BindRow)[] {
  const binds = features.flatMap(row => {
    const bind = row.kind === 'world.sets' ? (row as { readonly bind?: Omit<BindRow, 'kind'> }).bind : undefined;
    return bind === undefined ? [] : [bind];
  });
  if (binds.length === 0) return features;
  if (binds.length > 1 || features.some(row => row.kind === 'world.bind-sets')) throw new Error('Named-place binding is declared twice');
  return [...features, { kind: 'world.bind-sets', ...binds[0] } as BindRow];
}
