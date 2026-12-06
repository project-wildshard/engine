// WASM-HOST H13: one admitted module, two explicit item handles, on ABI v2 (the numeric frame); all actions numeric.
// Inputs: [tick, dt, action, entity, fuel, cooldown].
import * as n from './sdk/as/wsNumeric';
export function onTick(): void {
  const action = n.input(2), entity = n.input(3), fuel = n.input(4);
  if ((entity == 1001 && (action == 1 || action == 2)) || (entity == 1002 && ((action == 3 && fuel > 0) || action == 4))) {
    n.effect(3, entity == 1001 ? 101 : 102, entity, action, 0); // declared event request
  }
}
