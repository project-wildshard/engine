// Meta FAST-ENGINE-RELEASE FER2c: a launcher `wrap` that logs when a cook job starts and ends, with the CPU slots it was
// granted, then runs the job. Arguments: <trace file> <the job's command...>; the slug is the job's last argument.
import {spawnSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
const [trace = '', command = '', ...args] = process.argv.slice(2);
const slug = args.at(-1) ?? '';
appendFileSync(trace, `${JSON.stringify({at: Date.now(), slug, event: 'start', slots: Number(process.env.COOK_CPU_SLOTS)})}\n`);
const result = spawnSync(command, args, {stdio: 'inherit'});
appendFileSync(trace, `${JSON.stringify({at: Date.now(), slug, event: 'end'})}\n`);
process.exitCode = result.status ?? 1;
