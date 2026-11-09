// Prueba la conexión con Ticketmaster y, opcionalmente, guarda los conciertos en la BD.
//
// Uso (desde backend/gateway-service):
//   npm run tm:check                                 # 10 conciertos en España
//   npm run tm:check -- --city=Bilbao --size=5
//   npm run tm:check -- --keyword=Rosalia --country=
//   npm run tm:check -- --city=Madrid --save         # además los guarda en la tabla concerts
import { parseArgs } from 'node:util';
import { searchMusicEvents } from '../src/service/ticketmasterService.js';
import { mapTicketmasterEvent, shouldImport } from '../src/mapper/concertMapper.js';

const { values: args } = parseArgs({
  options: {
    country: { type: 'string', default: 'ES' },
    city: { type: 'string' },
    keyword: { type: 'string' },
    size: { type: 'string', default: '10' },
    page: { type: 'string', default: '0' },
    save: { type: 'boolean', default: false },
  },
});

try {
  const { events, page } = await searchMusicEvents({
    countryCode: args.country,
    city: args.city,
    keyword: args.keyword,
    size: Number(args.size),
    page: Number(args.page),
  });

  console.log(`✅ Connected to Ticketmaster — ${page.totalElements} events found (showing ${events.length})\n`);
  const concerts = events.map(mapTicketmasterEvent);

  console.table(
    concerts.map((c) => ({
      date: [c.start_date, c.start_local_time?.slice(0, 5)].filter(Boolean).join(' '),
      name: c.name.slice(0, 40),
      venue: c.venue_name?.slice(0, 25),
      city: c.city,
      coords: c.latitude != null ? `${c.latitude.toFixed(3)}, ${c.longitude.toFixed(3)}` : '—',
      price: c.price_min != null ? `${c.price_min}–${c.price_max} ${c.currency}` : '—',
    }))
  );

  if (args.save) {
    // Import dinámico: si no se usa --save, el script no necesita la BD.
    const { upsertConcerts } = await import('../src/repository/concertRepository.js');
    const { default: db } = await import('../src/db/db.js');
    try {
      const { inserted, updated } = await upsertConcerts(concerts.filter(shouldImport));
      console.log(`\n💾 Saved to concerts: ${inserted} new, ${updated} updated`);
    } finally {
      await db.close();
    }
  }
} catch (err) {
  console.error(`❌ ${err.message}`);
  process.exitCode = 1;
}
