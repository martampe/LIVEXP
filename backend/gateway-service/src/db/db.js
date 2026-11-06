import pg from 'pg';
import config from '../config.js';

const pool = new pg.Pool(config.db);

export default {
  // Usar SIEMPRE parámetros ($1, $2...) — nunca concatenar valores en el SQL.
  query: (text, params) => pool.query(text, params),
  checkConnection: () => pool.query('SELECT 1'),
  close: () => pool.end(), // para scripts que terminan (el servidor nunca la llama)
};
