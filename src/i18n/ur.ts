import { UR1 } from './ur/part1';
import { UR2 } from './ur/part2';
import { UR3 } from './ur/part3';
import { UR4 } from './ur/part4';
import { UR5 } from './ur/part5';
import { UR6 } from './ur/part6';
import { UR7 } from './ur/part7';
import { UR8 } from './ur/part8';

/**
 * Urdu. Keys are the English text exactly as written in the code; values keep
 * every {placeholder}. Written for shopkeepers in Pakistan: everyday shop
 * words (بل، کھاتہ، ادھار، اسٹاک) over formal ones. A native speaker should
 * read it through before release. `npx tsx scripts/i18n-keys.ts` lists anything missing.
 */
export const UR: Record<string, string> = { ...UR1, ...UR2, ...UR3, ...UR4, ...UR5, ...UR6, ...UR7, ...UR8 };
