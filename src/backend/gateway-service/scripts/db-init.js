// Aplica db/init.sql usando la conexión del .env (alternativa a psql).
// Es seguro repetirlo: el esquema usa IF NOT EXISTS.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import db from '../src/db/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sqlPath = path.resolve(__dirname, '../../../db/init.sql');

try {
  await db.query(await fs.readFile(sqlPath, 'utf8'));
  console.log(`✅ Schema applied (${path.relative(process.cwd(), sqlPath)})`);
} catch (err) {
  console.error(`❌ ${err.message}`);
  process.exitCode = 1;
} finally {
  await db.close();
}
