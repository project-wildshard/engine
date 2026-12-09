// HOST-AUDIT HA9: a material graph binds a weather channel as `{ day: 'weather.<id>' }`; the page's weather serves the
// channels (the five built-in, and a climate's declared ones) and the HUD's weather reads for its life.
import { expect, test } from 'vitest';
import { Scope } from '@wildshard/engine/app/scope';
import { engineRead, serveRead, serveWeatherChannels, weatherChannel } from '@wildshard/engine/ui/engineReads';
import { graphParamFeeds } from './clientGraphs';

type Source = Parameters<typeof graphParamFeeds>[0];
const SOURCE = { identity: { slug: 'weather-fixture' }, look: { keys: [], dayOverride: null }, state: { shared: [], player: [] } } as unknown as Source;

test('a weather.<id> key reads the served channel, at rest (0) while no weather serves it', () => {
  const feeds = graphParamFeeds(SOURCE), set = new Map<string, unknown>();
  feeds.attach({ bindings: [{ param: 'wet', bind: { day: 'weather.wet' } }, { param: 'dust', bind: { day: 'weather.dust' } }],
    setParam: (name: string, value: unknown) => { set.set(name, value); } }, { wet: { type: 'float', value: 0 }, dust: { type: 'float', value: 0 } } as never);
  expect(set.get('wet')).toBe(0);
  const weather = new Scope('weather'), values: Record<string, number> = { wet: 0.75, dust: 0.25 };
  serveWeatherChannels(channel => values[channel], weather);
  feeds.tick(0.1);
  expect([set.get('wet'), set.get('dust')]).toEqual([0.75, 0.25]);
  weather.dispose();
  expect(weatherChannel('wet')).toBeUndefined();
  feeds.tick(0.1);
  expect(set.get('wet')).toBe(0);
});

test('the weather reads are served for the owner\'s life', () => {
  const weather = new Scope('weather');
  serveRead('weather.state', () => 'storm', weather);
  serveRead('weather.intensity', () => 0.5, weather);
  expect([engineRead('weather.state'), engineRead('weather.intensity')]).toEqual(['storm', 0.5]);
  weather.dispose();
  expect(engineRead('weather.state')).toBeUndefined();
});
