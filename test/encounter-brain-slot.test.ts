import {expect,test} from 'vitest';
import {Rng} from '@wildshard/format/seededRng';
import type {Brain} from '@wildshard/format/encounterBrain';
import {brainSlot,EncounterBrainLane} from '../src/server/engine/ai/encounterBrain';

// HOST-AUDIT HA18 (format 0.114, lane titan-2) G9: a fight's sim-read slot (the Storm Titan's view module, which eases his
// pose from his life, clocks, pose and spear) reads the brain's memory as its sources and writes its cells back into it,
// where the brain reads them on its next call (H18). A source `life/hp` is the memory slot `life.hp`; a cell is the slot
// of its own name. Nothing names a fight: the slot is the memory's.
const BRAIN:Brain={program:'brainSlot',think:0.1,verbs:1,memory:[{field:'life.hp',initial:400},{field:'spear.x',initial:-3},{field:'bend',initial:0}],
  marks:[],views:[],lines:[],strikes:[]};
const refused={prepare:()=>{ throw new Error('no call in this test'); }};

test('HA18 (0.114): a brain\'s memory is its sim-read slot: sources read it, cells write it (G9)',()=>{
  const lane=new EncounterBrainLane(BRAIN,refused,new Rng(1)),slot=brainSlot(lane);
  expect(slot.source('life/hp')).toBe(400);
  expect(slot.source('spear/x')).toBe(-3);
  const bend=slot.cell('bend');
  expect(bend.value).toBe(0);
  bend.value=0.25;
  expect(lane.memory()).toEqual([400,-3,0.25]);
  // a restore moves what the slot reads
  lane.adopt([10,2,0.5]);
  expect(slot.source('life/hp')).toBe(10);
  expect(bend.value).toBe(0.5);
  expect(()=>slot.source('life/mana')).toThrow(/no memory life.mana/u);
  expect(()=>slot.source('hp')).toThrow(/names no field/u);
  expect(()=>slot.cell('raise')).toThrow(/no memory raise/u);
  expect(()=>{ bend.value=Number.NaN; }).toThrow(/finite/u);
});
