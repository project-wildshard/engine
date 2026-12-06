// WASM-HOST H13: the scene door on ABI v2 (the numeric frame). Door ownership stays in declared shared state; the
// platform projects it to the panel/collider. Input 8 is the first shared field, after the state counts.
import * as n from './sdk/as/wsNumeric';
export function onTick(): void {
  let open = n.input(8), toggled = false;
  for (let i = 0; i < n.events(); i++) if (n.eventType(i) == 201) { open = 1 - open; toggled = true; }
  if (toggled) n.effect(5, 101, open, 0, 0);
  n.setState(0, n.state(0) + 1); // continuation witness: the host keeps the call count between calls
}
