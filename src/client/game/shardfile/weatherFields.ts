import { EasedFields } from '@wildshard/engine/world/easedFields';
import { parseEasedFields } from '@wildshard/format/easedFields';
import { readableQuestState } from '../../../shared/game/quest/boundState';
import { sceneScalar } from './sceneInputs';
import { climateChannelField } from '../../../shared/game/weather/climate';
import { installEnteredRuntimeService } from '../shard/retainedHooks';
import type { ShardContext } from '../shard/context';

const weatherFields = new Map<string, EasedFields>();
/** Client-only weather targets read an existing quest's flag book. Load/enter snaps; play eases. */
export function installWeatherFields(ctx: ShardContext, input: unknown, quest: string): void {
  const fields = new EasedFields(parseEasedFields(input));
  if (fields.rows.fields.some(row => !ctx.product.shardfile.state.shared.some(field => field.name === row.field && field.privacy === 'host' && field.type === 'f64')))
    throw new Error('Weather presentation requires declared host fields');
  if (ctx.scope.disposed) throw new Error('Weather presentation left during admission');
  // FORMAT-PRUNE FP49: the entry's bound quest (a quest page), else the shard's declared one (a scene shard, whose quests a
  // grid stay may install after this plan): until it is installed the fields hold their else values, and its first read snaps
  const flags = (): readonly string[] | undefined => readableQuestState(ctx.scope, ctx.product.slug, quest)?.flags.all;
  let snapped = false;
  // HOST-AUDIT HA9: a field a climate channel writes is the climate's (the page's climate view writes it from the server's rows)
  const climate = new Set(ctx.product.shardfile.rows.weather.flatMap(row => 'climate' in row ? (row.climate?.channels ?? []).flatMap(channel => climateChannelField(channel) ?? []) : []));
  const own = fields.rows.fields.filter(row => !climate.has(row.field));
  const publish = (): void => { for (const row of own) sceneScalar(ctx.product.slug, row.field).value = fields.value(row.field); };
  const snap = (): void => { const all = flags(); snapped = all !== undefined; fields.step(0, all ?? [], true); publish(); };
  weatherFields.set(ctx.product.slug, fields);
  ctx.debug.expose('weatherFields', fields);
  ctx.scope.onDispose(() => { if (weatherFields.get(ctx.product.slug) === fields) weatherFields.delete(ctx.product.slug); });
  installEnteredRuntimeService(ctx, scope => { snap(); scope.onDispose(() => {
    for (const row of own) sceneScalar(ctx.product.slug, row.field).value = row.else;
  }); });
  ctx.system({ id: 'game.weather.fields', phase: 'update', run: dt => {
    const all = flags();
    if (all === undefined) return;
    if (snapped) fields.step(dt, all); else { snapped = true; fields.step(0, all, true); }
    publish();
  } });
}
/** Capture tooling settles the admitted table against real quest facts; no field or target is supplied by a shard. */
export function settleWeatherFields(slug: string, flags: readonly string[]): void {
  const fields = weatherFields.get(slug); if (fields === undefined) throw new Error('Weather fields are not installed');
  fields.step(0, flags, true);
  for (const row of fields.rows.fields) sceneScalar(slug, row.field).value = fields.value(row.field);
}
