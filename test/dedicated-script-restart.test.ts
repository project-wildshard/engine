import { expect, test } from 'vitest';
import { NetClient } from '../src/client/engine/net/client';
import { directLoopback } from '../src/test/engine/netLoopback';
import type { PlayerDoc } from '../src/server/host/dedicated/playerDoc';
import { bookOf, enter, open, quit, readBack, run, type Phone } from './fixtures/dedicatedDoc';

// WASM-HOST H7, Jake's W17: a save from an older script contract restarts that script from its declared start, and the
// player is seated with the rest of their doc. Before, the book part threw "Incompatible director snapshot" and the room
// refused the seat (the fixture's post throws on a refusal).
function seat(room: Awaited<ReturnType<typeof open>>, device: string, doc: PlayerDoc): Phone {
  const link = directLoopback(), client = new NetClient(link.client);
  room.seat({ device, name: device, body: `p.${device}`, doc, seq: 0 }, link.server, () => { client.hello('', { player: device, name: device }); link.pump(); });
  link.pump();
  return { device, client, link };
}

test('a doc whose chapter script contract changed seats, and that script starts from its declared start', { timeout: 20_000 }, async () => {
  const room = await open('script-restart'), lead = enter(room, 'device:lead'), first = enter(room, 'device:first');
  run(room, [lead, first], 5);
  const parts = bookOf(room, 'device:first').exported(), id = Object.keys(parts).find(name => name.startsWith('chapter:'));
  if (id === undefined) throw new Error(`No chapter part in ${Object.keys(parts).join(', ')}`);
  const doc = readBack(quit(first)); if (doc === null) throw new Error('No doc');
  // an older build's chapter script: the same continuation, its script lane's contract naming another module
  // and a later stage, so a resumed save would show
  const part = JSON.parse(parts[id] ?? '') as { stages: string; script: string }, script = JSON.parse(part.script) as { contract: { module: string } };
  const stages = { ...JSON.parse(part.stages) as object, state: { tick: 7, stage: 1 } };
  const older = JSON.stringify({ ...part, stages: JSON.stringify(stages), script: JSON.stringify({ ...script, contract: { ...script.contract, module: 'an older build' } }) });
  const old: PlayerDoc = { ...doc, book: { ...doc.book, parts: { ...doc.book.parts, [id]: older } } };
  const restarted = seat(room, 'device:old', old), fresh = enter(room, 'device:fresh');
  expect(room.bodyOf('device:old')).toBeDefined();
  run(room, [lead, restarted, fresh], 3);
  expect(bookOf(room, 'device:old').restarted).toEqual([id]);
  // it runs from its declared start: the same stage cursor and script tick as a seat that had no save, not the saved ones
  // (its memory differs only by what each player's own position fed it)
  const cursor = (device: string): unknown => { const row = JSON.parse(bookOf(room, device).exported()[id] ?? '') as { stages: string; script: string };
    return { stages: JSON.parse(row.stages) as unknown, tick: (JSON.parse(row.script) as { host: { tick: number } }).host.tick }; };
  expect(cursor('device:old')).toEqual(cursor('device:fresh'));
  expect(cursor('device:old')).not.toMatchObject({ stages: stages });
  // the rest of the doc is kept: where they stood
  expect(Math.round(room.bodyOf('device:old')?.position.x ?? Number.NaN)).toBe(Math.round(doc.at.x));
});
