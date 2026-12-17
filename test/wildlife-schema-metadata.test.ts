import {expect,test} from 'vitest';
import * as v from 'valibot';
import {registeredJsonSchema,namedJsonSchema} from '../src/shared/host/formatJsonSchema';
import {ReturnProgramSchema} from '@wildshard/format/namedJsonContracts';
import {ReturnProjectionV2Schema} from '@wildshard/format/returnProjectionV2';
import {WildlifePopulationSchema} from '@wildshard/format/wildlifePopulation';
import {validateNamedJsonSchema} from '../src/shared/game/shardfile/customSchema';
import {loadHeadlessFolder} from '../src/server/host/headlessFolder';
import {builtFolder} from '../src/test/game/builtFolder';
import {liveWildlifeName} from './fixtures/livePin';

// ZONE-SNAPSHOTS ZS10 (J507): the population is Nalati's live pin, not a frozen copy of an old revision. HOST-AUDIT HA15
// (lane f114-pins2): its file is the one the camps' herd names (r27 `actors/populations/<id>`), checked by that name's schema.
const NAME=liveWildlifeName('nalati-grasslands');
function registered():Readonly<Record<string,unknown>>{const schema=registeredJsonSchema(NAME);if(schema===undefined)throw new Error(`No schema for ${NAME}`);return schema;}
const wildlife=new TextDecoder().decode(await (await loadHeadlessFolder(builtFolder('nalati-grasslands'))).file(NAME));

const object=v.record(v.string(),v.unknown());
function structure(schema:Readonly<Record<string,unknown>>):Record<string,unknown>{const {$schema:_schema,...body}=schema;return body;}

test('wildlife metadata shares whole original return grammars without dropping constraints',()=>{
 const schema=registered(),definitions=v.parse(object,schema['definitions']),properties=v.parse(object,schema['properties']);
 expect(properties['admission']).toEqual({$ref:'#/definitions/legacyReturn'});
 expect(properties['pasture']).toEqual({$ref:'#/definitions/legacyReturn'});
 const legacy=structure(namedJsonSchema(ReturnProgramSchema)),legacyProperties=v.parse(object,legacy['properties']);
 expect(definitions['legacyReturn']).toEqual({...legacy,properties:{...legacyProperties,v2:{$ref:'#/definitions/projection'}}});
 expect(definitions['projection']).toEqual(structure(namedJsonSchema(ReturnProjectionV2Schema)));
 expect(schema['$comment']).toBe('@wildshard/format/wildlifePopulation#WildlifePopulationSchema');
});
test('factored metadata retains the complete original population and every original wire/native refusal',()=>{
 const schema=registered();
 const original:unknown=JSON.parse(wildlife),body=v.parse(WildlifePopulationSchema,original),before=JSON.stringify(original);
 expect(body).toEqual(original);
 expect(validateNamedJsonSchema(schema,new TextEncoder().encode(wildlife))).toEqual(original);
 for(const input of [{...body,admission:{...body.admission,bytes:4}},
  {...body,pasture:{...body.pasture,v2:{}}},{...body,foreign:true}]){
  expect(()=>v.parse(WildlifePopulationSchema,input)).toThrow();
  expect(()=>validateNamedJsonSchema(schema,new TextEncoder().encode(JSON.stringify(input)))).toThrow();
 }
 expect(JSON.stringify(original)).toBe(before);
});
