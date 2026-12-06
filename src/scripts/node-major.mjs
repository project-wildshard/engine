// 2026-12-06 (lane opus-wasm-server): a land must run on the Node major the repo pins. CI's setup-node reads
// `.node-version`; a shell on another major runs the push gate on a runtime CI never uses, so its reads mislead (a
// garbage-collection test failed on Node 24 and passed on the pinned 26, and was nearly reported as a main red).
import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';

const MAJOR=/^v?(\d+)(?:\.|$)/u;

/** Why `running` is not the Node major `root/.node-version` pins, or '' when it is, or when the checkout pins none.
 * @param {string} root @param {string} running a Node version such as process.versions.node @returns {string} */
export function nodeMajorRefusal(root,running){
 const file=join(root,'.node-version');
 if(!existsSync(file))return '';
 const pin=readFileSync(file,'utf8').trim(),want=MAJOR.exec(pin)?.[1],have=MAJOR.exec(running)?.[1];
 if(want===undefined)return `.node-version names no Node major (${JSON.stringify(pin)})`;
 if(want===have)return '';
 return `this shell runs Node ${running}, but .node-version pins Node ${want}, the Node CI runs: switch the shell to Node ${want} (nvm use ${want}) and run again`;
}
