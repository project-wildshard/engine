// HOST-AUDIT HA5: the neutral key a per-zone record is filed under (parity baselines, calibration reports, save pins),
// so no tracked path names a zone. The record itself still carries its slug; the key is only its file name.
import {createHash} from 'node:crypto';

/** The first 12 hex of sha256(slug): stable for a slug, and names no zone. @param {string} slug */
export function zoneKey(slug){return createHash('sha256').update(slug).digest('hex').slice(0,12);}
