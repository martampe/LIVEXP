// Importa TODOS los conciertos de un país (por defecto España) a la tabla concerts.
//
// Uso (desde la raíz):
//   npm run tm:import                       # España, próximos 24 meses
//   npm run tm:import -- --months=6
//   npm run tm:import -- --country=PT
//
// Ticketmaster solo deja recorrer los primeros 1000 resultados de una búsqueda (size * page < 1000),
// así que pedimos mes a mes: cada mes tiene muchos menos de 1000 conciertos y lo recorremos entero.
// Se puede ejecutar las veces que haga falta: los conciertos que ya existen se actualizan, no se duplican.
import { parseArgs } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import { searchMusicEvents } from '../src/service/ticketmasterService.js';
import { mapTicketmasterEvent, shouldImport } from '../src/mapper/concertMapper.js';
import { upsertConcerts } from '../src/repository/concertRepository.js';
import db from '../src/db/db.js';

const PAGE_SIZE = 200;      // máximo que permite Ticketmaster
const MAX_RESULTS = 1000;   // límite de paginación de Ticketmaster por búsqueda
const DELAY_MS = 250;       // máximo 5 peticiones por segundo en el plan gratuito

const { values: args } = parseArgs({
  options: {
    country: { type: 'string', default: 'ES' },
    months: { type: 'string', default: '24' },
  },
});

const months = Number(args.months);
if (!Number.isInteger(months) || months < 1 || months > 60) {
  console.error('❌ --months must be an integer between 1 and 60');
  process.exit(1);
}

// Ventanas de un mes: [ahora, inicio del mes siguiente), [inicio de ese mes, el siguiente)...
function monthWindows(count) {
  const windows = [];
  let start = new Date();
  for (let i = 0; i < count; i++) {
    const next = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    // Termina 1 segundo antes del mes siguiente para que las ventanas no se solapen.
    windows.push({ start, end: new Date(next.getTime() - 1000) });
    start = next;
  }
  return windows;
}

// Todos los eventos de una ventana, página a página.
async function fetchWindow({ start, end }) {
  const events = [];
  for (let page = 0; ; page++) {
    const result = await searchMusicEvents({
      countryCode: args.country,
      startDate: start,
      endDate: end,
      size: PAGE_SIZE,
      page,
    });
    events.push(...result.events);
    await sleep(DELAY_MS);

    const { totalPages = 0, totalElements = 0 } = result.page;
    if (page + 1 >= totalPages) break;
    if ((page + 2) * PAGE_SIZE > MAX_RESULTS) {
      console.warn(`   ⚠️  ${totalElements} events this month, only the first ${MAX_RESULTS} can be fetched`);
      break;
    }
  }
  return events;
}

let totals = { found: 0, inserted: 0, updated: 0, withoutCoords: 0, excluded: 0 };

try {
  console.log(`Importing music events in ${args.country || 'all countries'} for the next ${months} months...\n`);

  for (const window of monthWindows(months)) {
    const label = window.start.toISOString().slice(0, 7);
    const all = (await fetchWindow(window)).map(mapTicketmasterEvent);
    const concerts = all.filter(shouldImport);
    totals.excluded += all.length - concerts.length;
    const { inserted, updated } = await upsertConcerts(concerts);
    const withoutCoords = concerts.filter((c) => c.latitude === null || c.longitude === null).length;

    totals = {
      ...totals,
      found: totals.found + concerts.length,
      inserted: totals.inserted + inserted,
      updated: totals.updated + updated,
      withoutCoords: totals.withoutCoords + withoutCoords,
    };
    if (concerts.length) console.log(`   ${label}: ${concerts.length} events (${inserted} new, ${updated} updated)`);
  }

  console.log(`\n✅ Done: ${totals.found} events — ${totals.inserted} new, ${totals.updated} updated`);
  if (totals.excluded) {
    console.log(`   (${totals.excluded} skipped because their venue is excluded, see concertMapper.js)`);
  }
  if (totals.withoutCoords) {
    console.log(`   (${totals.withoutCoords} have no coordinates and won't appear on the map)`);
  }
} catch (err) {
  console.error(`\n❌ ${err.message}`);
  console.error(`   Saved before the error: ${totals.inserted} new, ${totals.updated} updated`);
  process.exitCode = 1;
} finally {
  await db.close();
}
