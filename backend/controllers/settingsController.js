import { query as dbQuery, pool } from '../models/db.js';

const db = { query: dbQuery, pool };

const allowedKeys = [
  'company_name',
  'company_address',
  'company_gstin',
  'company_phone',
  'company_email',
  'invoice_terms',
  'po_approval_threshold',
  'bank_name',
  'bank_account_no',
  'bank_ifsc',
  'app_timezone',
  'invoice_tolerance_pct'
];

const PUBLIC_KEYS = [
  'company_name',
  'company_address',
  'company_gstin',
  'company_phone',
  'company_email',
  'invoice_terms'
];

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;

export const getPublicSettings = async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT key, value FROM settings WHERE key = ANY($1) ORDER BY key ASC`,
      [PUBLIC_KEYS]
    );
    return res.status(200).json({ success: true, settings: result.rows });
  } catch (error) {
    next(error);
  }
};

export const getSettings = async (req, res, next) => {
  try {
    const result = await db.query(`SELECT key, value FROM settings ORDER BY key ASC`);
    return res.status(200).json({ success: true, settings: result.rows });
  } catch (error) {
    next(error);
  }
};

export const updateSettings = async (req, res, next) => {
  const client = await db.pool.connect();
  try {
    const updates = Object.entries(req.body || {}).filter(([key]) => allowedKeys.includes(key));
    if (!updates.length) {
      return res.status(400).json({ success: false, message: 'No valid settings provided.' });
    }

    for (const [key, value] of updates) {
      const strVal = String(value ?? '').trim();
      if (key === 'company_gstin' && strVal && !GSTIN_REGEX.test(strVal)) {
        return res.status(400).json({ success: false, message: 'Invalid company_gstin format.' });
      }
      if (key === 'bank_ifsc' && strVal && !IFSC_REGEX.test(strVal)) {
        return res.status(400).json({ success: false, message: 'Invalid bank_ifsc format.' });
      }
      if (key === 'po_approval_threshold') {
        const num = Number(strVal);
        if (!Number.isFinite(num) || num <= 0) {
          return res.status(400).json({ success: false, message: 'po_approval_threshold must be a positive number.' });
        }
      }
    }

    await client.query('BEGIN');
    for (const [key, value] of updates) {
      await client.query(`
        INSERT INTO settings (key, value) VALUES ($1, $2)
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
      `, [key, String(value ?? '').trim()]);
    }
    await client.query('COMMIT');

    return res.status(200).json({ success: true, message: 'Settings saved successfully.' });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally {
    client.release();
  }
};

export default { getSettings, getPublicSettings, updateSettings };
