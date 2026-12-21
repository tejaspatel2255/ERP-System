import dotenv from 'dotenv';
import pg from 'pg';
import logger from '../utils/logger.js';

dotenv.config();

const { Pool } = pg;

const sslConfig = {
  rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false'
};

if (process.env.DB_SSL_CA) {
  sslConfig.ca = process.env.DB_SSL_CA.replace(/\\n/g, '\n');
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: sslConfig,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  statement_timeout: 15000,
  idle_in_transaction_session_timeout: 30000
});

pool.on('error', (err) => {
  logger.error({ err: err.message }, 'Unexpected error on idle database client');
});

const query = async (text, params) => {
  const start = Date.now();
  try {
    const res = await pool.query(text, params);
    const duration = Date.now() - start;
    if (duration > 1000) {
      logger.warn({ text, duration }, 'Slow query detected');
    }
    return res;
  } catch (error) {
    logger.error({ text, error: error.message }, 'Database query execution failed');
    throw error;
  }
};

export { query, pool };
export default { query, pool };
