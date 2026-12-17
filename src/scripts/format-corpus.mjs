// The format package's one corpus export (SHARD-SOURCE SS4): the folder its pin file names. Format keys the export by a
// neutral name rather than the zone's slug (meta HOST-AUDIT HA5), so readers find it by its pin, whatever its name.
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';

/** The export's pin file and folder, relative to the format root. @param {string} formatRoot */
export function formatCorpusExport(formatRoot){
  const pins=readdirSync(join(formatRoot,'corpus/exports')).filter(name=>name.endsWith('.pin.json'));
  if(pins.length!==1)throw new Error(`format corpus: expected one corpus/exports/*.pin.json, found ${pins.length}`);
  const pin=`corpus/exports/${pins[0]}`,folder=JSON.parse(readFileSync(join(formatRoot,pin),'utf8')).folder;
  if(typeof folder!=='string'||!folder.startsWith('corpus/exports/'))throw new Error(`format corpus: ${pin} names no folder`);
  return {pin,folder};
}
