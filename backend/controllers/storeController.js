import { parsePagination } from '../utils/pagination.js';
import { query as dbQuery, pool } from '../models/db.js';
import { logActivity } from './userController.js';
const db = { query: dbQuery, pool };

import { escapeLike } from '../utils/escapeLike.js';
import { generateDocNumber } from '../utils/generateDocNumber.js';

const VALID_ITEM_TYPES = new Set(['Raw Material', 'Finished Good', 'Consumable', 'Spare']);

const validateItemPayload = ({ item_code, name, unit, reorder_level, item_type }) => {
  if (!item_code?.trim() || !name?.trim() || !unit?.trim()) {
    return 'item_code, name, and unit are required.';
  }
  const reorder = reorder_level === undefined || reorder_level === null || reorder_level === '' ? 0 : Number(reorder_level);
  if (!Number.isFinite(reorder) || reorder < 0) {
    return 'reorder_level must be a non-negative number.';
  }
  const type = item_type || 'Raw Material';
  if (!VALID_ITEM_TYPES.has(type)) {
    return `item_type must be one of: ${Array.from(VALID_ITEM_TYPES).join(', ')}.`;
  }
  return null;
};

// ==========================================
// 1. ITEM CATEGORIES
// ==========================================

export const getCategories = async (req, res, next) => {
  try {
    const result = await db.query(`SELECT * FROM item_categories ORDER BY name ASC`);
    return res.status(200).json({ success: true, categories: result.rows });
  } catch (error) {
    next(error);
  }
};

export const createCategory = async (req, res, next) => {
  const { name } = req.body;
  if (!name?.trim()) return res.status(400).json({ success: false, message: 'Category name is required.' });

  try {
    const result = await db.query(
      `INSERT INTO item_categories (name) VALUES ($1) ON CONFLICT (name) DO NOTHING RETURNING *`,
      [name.trim()]
    );
    if (result.rows.length === 0) {
      return res.status(409).json({ success: false, message: 'Category already exists.' });
    }
    return res.status(201).json({ success: true, category: result.rows[0] });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// 2. ITEM MASTER
// ==========================================

export const getItems = async (req, res, next) => {
  try {
    const { page, limit, offset } = parsePagination(req, { defaultLimit: 50, maxLimit: 100 });
    const search = req.query.search || '';
    const categoryId = req.query.categoryId || '';

    const params = [`%${search}%`];
    let whereStr = `WHERE (i.name ILIKE $1 OR i.item_code ILIKE $1)`;

    if (categoryId) {
      params.push(categoryId);
      whereStr += ` AND i.category_id = $${params.length}`;
    }

    const countRes = await db.query(
      `SELECT COUNT(*)::int FROM items i ${whereStr}`,
      params
    );
    const totalCount = countRes.rows[0].count;
    const totalPages = Math.ceil(totalCount / limit);

    params.push(limit, offset);
    const result = await db.query(`
      SELECT i.*, ic.name AS category_name
      FROM items i
      LEFT JOIN item_categories ic ON i.category_id = ic.id
      ${whereStr}
      ORDER BY i.name ASC
      LIMIT $${params.length - 1} OFFSET $${params.length}
    `, params);

    return res.status(200).json({
      success: true,
      items: result.rows,
      pagination: { page, limit, totalCount, totalPages }
    });
  } catch (error) {
    next(error);
  }
};

export const createItem = async (req, res, next) => {
  const { item_code, name, description, unit, category_id, reorder_level, item_type } = req.body;
  const validationErr = validateItemPayload({ item_code, name, unit, reorder_level, item_type });
  if (validationErr) {
    return res.status(400).json({ success: false, message: validationErr });
  }
  const reorder = reorder_level === undefined || reorder_level === null || reorder_level === '' ? 0 : Number(reorder_level);
  const type = item_type || 'Raw Material';

  try {
    const result = await db.query(`
      INSERT INTO items (item_code, name, description, unit, category_id, reorder_level, current_stock, item_type)
      VALUES ($1, $2, $3, $4, $5, $6, 0, $7)
      RETURNING *
    `, [item_code.trim(), name.trim(), description || null, unit.trim(), category_id || null, reorder, type]);

    await logActivity(req.user.id, 'CREATE_ITEM', 'store', result.rows[0].id, req);
    return res.status(201).json({ success: true, item: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ success: false, message: `Item code '${item_code}' already exists.` });
    }
    next(error);
  }
};

export const getItemById = async (req, res, next) => {
  const { id } = req.params;
  try {
    const result = await db.query(`
      SELECT i.*, ic.name AS category_name
      FROM items i
      LEFT JOIN item_categories ic ON i.category_id = ic.id
      WHERE i.id = $1
    `, [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Item not found.' });
    }
    return res.status(200).json({ success: true, item: result.rows[0] });
  } catch (error) {
    next(error);
  }
};

export const updateItem = async (req, res, next) => {
  const { id } = req.params;
  const { item_code, name, description, unit, category_id, reorder_level, item_type, is_active } = req.body;
  const validationErr = validateItemPayload({ item_code, name, unit, reorder_level, item_type });
  if (validationErr) {
    return res.status(400).json({ success: false, message: validationErr });
  }
  const reorder = reorder_level === undefined || reorder_level === null || reorder_level === '' ? 0 : Number(reorder_level);
  const type = item_type || 'Raw Material';

  try {
    const result = await db.query(`
      UPDATE items
      SET item_code = $1, name = $2, description = $3, unit = $4, category_id = $5, reorder_level = $6, item_type = $7,
          is_active = COALESCE($8, is_active), updated_at = NOW()
      WHERE id = $9
      RETURNING *
    `, [item_code.trim(), name.trim(), description || null, unit.trim(), category_id || null, reorder, type, typeof is_active === 'boolean' ? is_active : null, id]);

    if (result.rows.length === 0) return res.status(404).json({ success: false, message: 'Item not found.' });
    await logActivity(req.user.id, 'UPDATE_ITEM', 'store', id, req);
    return res.status(200).json({ success: true, item: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ success: false, message: `Item code '${item_code}' already exists.` });
    }
    next(error);
  }
};

export const deleteItem = async (req, res, next) => {
  const { id } = req.params;
  try {
    const stockCheck = await db.query(`SELECT current_stock FROM items WHERE id = $1`, [id]);
    if (stockCheck.rows.length === 0) return res.status(404).json({ success: false, message: 'Item not found.' });

    if (parseFloat(stockCheck.rows[0].current_stock) > 0) {
      return res.status(400).json({ success: false, message: 'Cannot delete item with existing stock. Issue or adjust stock first, or deactivate the item.' });
    }

    const refCheck = await db.query(`
      SELECT
        EXISTS(SELECT 1 FROM bom WHERE raw_material_id = $1 OR finished_item_id = $1) AS in_bom,
        EXISTS(SELECT 1 FROM purchase_order_items WHERE item_id = $1) AS in_po,
        EXISTS(SELECT 1 FROM sales_order_items WHERE item_id = $1) AS in_so,
        EXISTS(SELECT 1 FROM grn_items WHERE item_id = $1) AS in_grn,
        EXISTS(SELECT 1 FROM stock_transactions WHERE item_id = $1) AS in_tx
    `, [id]);
    const refs = refCheck.rows[0];
    if (refs.in_bom || refs.in_po || refs.in_so || refs.in_grn || refs.in_tx) {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete item referenced by BOMs, orders, GRNs, or stock transactions. Deactivate it instead (is_active = false).'
      });
    }

    await db.query(`DELETE FROM items WHERE id = $1`, [id]);
    await logActivity(req.user.id, 'DELETE_ITEM', 'store', id, req);
    return res.status(200).json({ success: true, message: 'Item deleted successfully.' });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// 3. GRN (STOCK IN)
// ==========================================

export const getGRNs = async (req, res, next) => {
  try {
    const { poId, startDate, endDate } = req.query;
    const params = [];
    let whereClauses = [];

    if (poId) { params.push(poId); whereClauses.push(`g.po_id = $${params.length}`); }
    if (startDate) { params.push(startDate); whereClauses.push(`g.received_date >= $${params.length}::date`); }
    if (endDate) { params.push(endDate); whereClauses.push(`g.received_date <= $${params.length}::date`); }

    const whereStr = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const result = await db.query(`
      SELECT g.id, g.grn_no, g.received_date, g.notes,
             po.po_no, v.name AS vendor_name,
             COUNT(gi.id)::int AS item_count,
             u.name AS received_by_name
      FROM grn g
      LEFT JOIN purchase_orders po ON g.po_id = po.id
      LEFT JOIN vendors v ON po.vendor_id = v.id
      LEFT JOIN grn_items gi ON g.id = gi.grn_id
      LEFT JOIN users u ON g.received_by = u.id
      ${whereStr}
      GROUP BY g.id, g.grn_no, g.received_date, g.notes, po.po_no, v.name, u.name
      ORDER BY g.received_date DESC, g.created_at DESC
    `, params);

    return res.status(200).json({ success: true, grns: result.rows });
  } catch (error) {
    next(error);
  }
};

export const createGRN = async (req, res, next) => {
  const { po_id, received_date, notes, items } = req.body;

  if (!po_id || !items || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ success: false, message: 'po_id and items array are required.' });
  }

  const tolPct = Number.isFinite(parseFloat(process.env.GRN_OVER_RECEIPT_PCT))
    ? parseFloat(process.env.GRN_OVER_RECEIPT_PCT)
    : 5;

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    // Lock PO row and verify status
    const poRes = await client.query(
      `SELECT * FROM purchase_orders WHERE id = $1 FOR UPDATE`,
      [po_id]
    );
    if (poRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Purchase order not found.' });
    }
    const po = poRes.rows[0];
    if (po.approval_status !== 'Approved' || ['Cancelled', 'Draft', 'Completed'].includes(po.status)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: `Cannot receive goods for PO with status '${po.status}' / approval '${po.approval_status}'.` });
    }

    const poItemsRes = await client.query(
      `SELECT item_id, qty FROM purchase_order_items WHERE po_id = $1`,
      [po_id]
    );
    const poItemMap = new Map(poItemsRes.rows.map((r) => [String(r.item_id), parseFloat(r.qty)]));

    const grnNo = await generateDocNumber(client, 'GRN');

    const grnRes = await client.query(`
      INSERT INTO grn (grn_no, po_id, received_date, received_by, notes)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
    `, [grnNo, po_id, received_date || new Date().toISOString().slice(0, 10), req.user.id, notes || null]);

    const grnId = grnRes.rows[0].id;

    for (const item of items) {
      const orderedQty = poItemMap.get(String(item.item_id));
      if (orderedQty === undefined) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: `Item ${item.item_id} is not on this purchase order.` });
      }

      const receivedQty = Number(item.received_qty);
      const rejectedQty = item.rejected_qty === undefined || item.rejected_qty === null || item.rejected_qty === '' ? 0 : Number(item.rejected_qty);

      if (!Number.isFinite(receivedQty) || receivedQty <= 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: `received_qty must be > 0 for item ${item.item_id}.` });
      }
      if (!Number.isFinite(rejectedQty) || rejectedQty < 0 || rejectedQty > receivedQty) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: `rejected_qty must be between 0 and received_qty for item ${item.item_id}.` });
      }

      const earlierRes = await client.query(`
        SELECT COALESCE(SUM(gi.received_qty - gi.rejected_qty), 0)::float AS accepted_so_far
        FROM grn g JOIN grn_items gi ON g.id = gi.grn_id
        WHERE g.po_id = $1 AND gi.item_id = $2
      `, [po_id, item.item_id]);
      const acceptedSoFar = earlierRes.rows[0].accepted_so_far;
      const newAccepted = receivedQty - rejectedQty;
      const maxAllowed = orderedQty * (1 + tolPct / 100);
      if (acceptedSoFar + newAccepted > maxAllowed + 1e-9) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          message: `Over-receipt for item ${item.item_id}: ordered ${orderedQty}, max allowed ${maxAllowed.toFixed(4)}.`
        });
      }

      await client.query(`
        INSERT INTO grn_items (grn_id, item_id, ordered_qty, received_qty, rejected_qty)
        VALUES ($1, $2, $3, $4, $5)
      `, [grnId, item.item_id, orderedQty, receivedQty, rejectedQty]);

      await client.query(`
        INSERT INTO qc_raw_material (grn_id, item_id, inspection_date, result, rejection_qty, notes)
        VALUES ($1, $2, CURRENT_DATE, 'Pending', 0, 'Awaiting raw-material QC approval.')
      `, [grnId, item.item_id]);
    }

    // Recalculate PO delivery status per item using accepted quantities
    let fullyReceived = true;
    let anyReceived = false;

    for (const poItem of poItemsRes.rows) {
      const acceptedSumRes = await client.query(`
        SELECT COALESCE(SUM(gi.received_qty - gi.rejected_qty), 0)::float AS total_accepted
        FROM grn g JOIN grn_items gi ON g.id = gi.grn_id
        WHERE g.po_id = $1 AND gi.item_id = $2
      `, [po_id, poItem.item_id]);

      const totalAccepted = acceptedSumRes.rows[0].total_accepted;
      if (totalAccepted > 0) anyReceived = true;
      if (totalAccepted < parseFloat(poItem.qty)) fullyReceived = false;
    }

    const newPoStatus = fullyReceived ? 'Completed' : (anyReceived ? 'Partially Received' : po.status);
    await client.query(
      `UPDATE purchase_orders SET status = $1, updated_at = NOW() WHERE id = $2 AND status <> 'Cancelled'`,
      [newPoStatus, po_id]
    );

    await client.query('COMMIT');
    await logActivity(req.user.id, 'CREATE_GRN', 'store', grnId, req);
    return res.status(201).json({ success: true, grn: grnRes.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally {
    client.release();
  }
};

export const getGRNById = async (req, res, next) => {
  const { id } = req.params;
  try {
    const grnRes = await db.query(`
      SELECT g.*, po.po_no, v.name AS vendor_name, u.name AS received_by_name
      FROM grn g
      LEFT JOIN purchase_orders po ON g.po_id = po.id
      LEFT JOIN vendors v ON po.vendor_id = v.id
      LEFT JOIN users u ON g.received_by = u.id
      WHERE g.id = $1
    `, [id]);

    if (grnRes.rows.length === 0) return res.status(404).json({ success: false, message: 'GRN not found.' });

    const itemsRes = await db.query(`
      SELECT gi.*, i.name AS item_name, i.item_code, i.unit
      FROM grn_items gi
      LEFT JOIN items i ON gi.item_id = i.id
      WHERE gi.grn_id = $1
    `, [id]);

    return res.status(200).json({ success: true, grn: grnRes.rows[0], items: itemsRes.rows });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// 4. STOCK ISSUE (STOCK OUT)
// ==========================================

export const issueStock = async (req, res, next) => {
  const { issue_to, reference_type, reference_id, date, notes, items } = req.body;

  if (reference_type === 'WorkOrder') {
    return res.status(400).json({
      success: false,
      message: 'WorkOrder material issues must go through POST /api/production/consumption.'
    });
  }

  if (!items || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ success: false, message: 'At least one item is required.' });
  }

  // Merge duplicate item lines and validate qty
  const mergedMap = new Map();
  for (const item of items) {
    const qty = Number(item.qty);
    if (!item.item_id || !Number.isFinite(qty) || qty <= 0) {
      return res.status(400).json({ success: false, message: `Invalid qty for item ${item.item_id}.` });
    }
    const rounded = Math.round(qty * 10000) / 10000;
    if (rounded <= 0) {
      return res.status(400).json({ success: false, message: `Invalid qty for item ${item.item_id}.` });
    }
    const key = String(item.item_id);
    mergedMap.set(key, Math.round(((mergedMap.get(key) || 0) + rounded) * 10000) / 10000);
  }

  // Sort by item_id to prevent deadlocks
  const sortedItems = Array.from(mergedMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([item_id, qty]) => ({ item_id, qty }));

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    const issueNo = await generateDocNumber(client, 'ISS');
    const issueDate = date || new Date().toISOString().slice(0, 10);

    const issueHeaderRes = await client.query(`
      INSERT INTO stock_issues (issue_no, issue_date, issued_to, reference_type, reference_id, notes, created_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING id
    `, [issueNo, issueDate, issue_to || null, reference_type || 'Manual', reference_id || null, notes || null, req.user.id]);
    const issueId = issueHeaderRes.rows[0].id;

    for (const item of sortedItems) {
      const stockRes = await client.query(
        `SELECT current_stock, name, item_code FROM items WHERE id = $1 FOR UPDATE`,
        [item.item_id]
      );
      if (stockRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ success: false, message: `Item ${item.item_id} not found.` });
      }

      const currentStock = parseFloat(stockRes.rows[0].current_stock);
      if (item.qty > currentStock) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          message: `Insufficient stock for ${stockRes.rows[0].name} (${stockRes.rows[0].item_code}). Available: ${currentStock}, Requested: ${item.qty}`
        });
      }

      await client.query(
        `INSERT INTO stock_issue_items (issue_id, item_id, qty) VALUES ($1, $2, $3)`,
        [issueId, item.item_id, item.qty]
      );

      await client.query(`
        INSERT INTO stock_transactions (item_id, transaction_type, qty, reference_type, reference_id, date, notes, created_by)
        VALUES ($1, 'OUT', $2, $3, $4, $5, $6, $7)
      `, [item.item_id, item.qty, reference_type || 'Manual', reference_id || issueId, issueDate, notes || `Issue: ${issueNo}`, req.user.id]);

      await client.query(`
        UPDATE items SET current_stock = current_stock - $1, updated_at = NOW() WHERE id = $2
      `, [item.qty, item.item_id]);
    }

    await client.query('COMMIT');
    await logActivity(req.user.id, 'ISSUE_STOCK', 'store', issueId, req);

    return res.status(201).json({ success: true, message: 'Stock issued successfully.', issueNo, issueId });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally {
    client.release();
  }
};

export const adjustStock = async (req, res, next) => {
  const { item_id, new_qty, delta, reason } = req.body;
  if (!item_id || !reason || !String(reason).trim()) {
    return res.status(400).json({ success: false, message: 'item_id and reason are required.' });
  }

  const hasNewQty = new_qty !== undefined && new_qty !== null && new_qty !== '';
  const hasDelta = delta !== undefined && delta !== null && delta !== '';
  if (!hasNewQty && !hasDelta) {
    return res.status(400).json({ success: false, message: 'Either new_qty or delta is required.' });
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    const itemRes = await client.query(
      `SELECT id, current_stock FROM items WHERE id = $1 FOR UPDATE`,
      [item_id]
    );
    if (itemRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Item not found.' });
    }

    const currentStock = parseFloat(itemRes.rows[0].current_stock);
    let diff = hasNewQty ? Number(new_qty) - currentStock : Number(delta);
    if (!Number.isFinite(diff)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Invalid adjustment quantity.' });
    }
    diff = Math.round(diff * 10000) / 10000;
    if (diff === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Adjustment delta cannot be zero.' });
    }

    const nextStock = Math.round((currentStock + diff) * 10000) / 10000;
    if (nextStock < 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Adjustment would result in negative stock.' });
    }

    const txType = diff > 0 ? 'IN' : 'OUT';
    const txQty = Math.abs(diff);

    await client.query(`
      INSERT INTO stock_transactions (item_id, transaction_type, qty, reference_type, reference_id, date, notes, created_by)
      VALUES ($1, $2, $3, 'Adjustment', $1, CURRENT_DATE, $4, $5)
    `, [item_id, txType, txQty, String(reason).trim(), req.user.id]);

    await client.query(
      `UPDATE items SET current_stock = $1, updated_at = NOW() WHERE id = $2`,
      [nextStock, item_id]
    );

    await client.query('COMMIT');
    await logActivity(req.user.id, 'ADJUST_STOCK', 'store', item_id, req);

    return res.status(200).json({ success: true, item_id, previous_stock: currentStock, current_stock: nextStock });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally {
    client.release();
  }
};

export const getIssues = async (req, res, next) => {
  try {
    const { refType, startDate, endDate } = req.query;
    const params = [`OUT`];
    let whereStr = `WHERE st.transaction_type = $1`;

    if (refType) { params.push(refType); whereStr += ` AND st.reference_type = $${params.length}`; }
    if (startDate) { params.push(startDate); whereStr += ` AND st.date >= $${params.length}::date`; }
    if (endDate) { params.push(endDate); whereStr += ` AND st.date <= $${params.length}::date`; }

    const result = await db.query(`
      SELECT st.id, st.date, st.reference_type, st.reference_id, st.notes, st.qty,
             i.name AS item_name, i.item_code, i.unit,
             u.name AS issued_by
      FROM stock_transactions st
      LEFT JOIN items i ON st.item_id = i.id
      LEFT JOIN users u ON st.created_by = u.id
      ${whereStr}
      ORDER BY st.date DESC, st.created_at DESC
    `, params);

    return res.status(200).json({ success: true, issues: result.rows });
  } catch (error) {
    next(error);
  }
};

export const getIssueById = async (req, res, next) => {
  const { id } = req.params;
  try {
    const result = await db.query(`
      SELECT st.*, i.name AS item_name, i.item_code, i.unit, u.name AS issued_by
      FROM stock_transactions st
      LEFT JOIN items i ON st.item_id = i.id
      LEFT JOIN users u ON st.created_by = u.id
      WHERE st.id = $1 AND st.transaction_type = 'OUT'
    `, [id]);

    if (result.rows.length === 0) return res.status(404).json({ success: false, message: 'Issue record not found.' });
    return res.status(200).json({ success: true, issue: result.rows[0] });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// 5. STOCK LEDGER (per item, running balance)
// ==========================================

export const getStockLedger = async (req, res, next) => {
  const { itemId } = req.params;
  const { startDate, endDate } = req.query;

  try {
    let openingBalance = 0;
    if (startDate) {
      const openRes = await db.query(`
        SELECT COALESCE(SUM(CASE WHEN transaction_type = 'IN' THEN qty ELSE -qty END), 0)::float AS opening_balance
        FROM stock_transactions
        WHERE item_id = $1 AND date < $2::date
      `, [itemId, startDate]);
      openingBalance = openRes.rows[0].opening_balance;
    }

    const params = [itemId, openingBalance];
    let dateFilter = '';

    if (startDate) { params.push(startDate); dateFilter += ` AND st.date >= ${params.length}::date`; }
    if (endDate) { params.push(endDate); dateFilter += ` AND st.date <= ${params.length}::date`; }

    const result = await db.query(`
      SELECT
        st.id,
        st.date,
        st.transaction_type,
        st.qty,
        st.reference_type,
        st.notes,
        st.created_at,
        u.name AS done_by,
        ($2::numeric + SUM(
          CASE WHEN st.transaction_type = 'IN' THEN st.qty ELSE -st.qty END
        ) OVER (ORDER BY st.date ASC, st.created_at ASC))::float AS running_balance
      FROM stock_transactions st
      LEFT JOIN users u ON st.created_by = u.id
      WHERE st.item_id = $1 ${dateFilter}
      ORDER BY st.date ASC, st.created_at ASC
    `, params);

    return res.status(200).json({ success: true, opening_balance: openingBalance, ledger: result.rows });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// 6. STOCK POSITION
// ==========================================

export const getStockPosition = async (req, res, next) => {
  try {
    const result = await db.query(`
      SELECT i.id, i.item_code, i.name, i.unit, i.current_stock, i.reorder_level,
             ic.name AS category_name,
             CASE
               WHEN i.current_stock <= 0 THEN 'Critical'
               WHEN i.current_stock <= i.reorder_level THEN 'Low'
               ELSE 'OK'
             END AS stock_status
      FROM items i
      LEFT JOIN item_categories ic ON i.category_id = ic.id
      ORDER BY i.name ASC
    `);

    return res.status(200).json({ success: true, stockPosition: result.rows });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// 7. REORDER ALERTS
// ==========================================

export const getStockAlerts = async (req, res, next) => {
  try {
    const result = await db.query(`
      SELECT i.id, i.item_code, i.name, i.unit, i.current_stock, i.reorder_level,
             ic.name AS category_name,
             (i.reorder_level - i.current_stock) AS shortage,
             CASE WHEN i.reorder_level > 0
               THEN ROUND((i.current_stock / i.reorder_level * 100)::numeric, 1)
               ELSE 0
             END AS stock_ratio_pct
      FROM items i
      LEFT JOIN item_categories ic ON i.category_id = ic.id
      WHERE i.current_stock <= i.reorder_level AND i.reorder_level > 0
      ORDER BY stock_ratio_pct ASC
    `);

    return res.status(200).json({ success: true, alerts: result.rows });
  } catch (error) {
    next(error);
  }
};

export default {
  getCategories,
  createCategory,
  getItems,
  createItem,
  getItemById,
  updateItem,
  deleteItem,
  getGRNs,
  createGRN,
  getGRNById,
  issueStock,
  getIssues,
  getIssueById,
  getStockLedger,
  getStockPosition,
  getStockAlerts
};
