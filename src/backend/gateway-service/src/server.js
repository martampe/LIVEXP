import app from './app.js';
import config from './config.js';
import db from './db/db.js';

app.listen(config.port, async () => {
  console.log(`Gateway listening on http://localhost:${config.port}`);
  try {
    await db.checkConnection();
    console.log('✅ Connected to PostgreSQL');
  } catch (err) {
    console.error('❌ Could not connect to PostgreSQL:', err.message);
  }
});
