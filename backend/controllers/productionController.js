import { query as dbQuery, pool } from '../models/db.js';
import { logActivity } from './userController.js';
import { generateDocNumber } from '../utils/generateDocNumber.js';
const db = { query: dbQuery, pool };

const getAssetWarning = async (client, assetId) => {
  if (!assetId) return null;
  const result = await client.query(`SELECT id, name, status FROM assets WHERE id = $1`, [assetId]);
  if (!result.rows.length) return { missing: true };
  const asset = result.rows[0];
  if (!['Under Repair', 'Maintenance'].includes(asset.status)) return null;
  return {
    asset_id: asset.id,
    asset_name: asset.name,
    status: asset.status,
    message: `Asset ${asset.name} is currently ${asset.status}.`
  };
};

// BOM
export const getBOMs = async (req, res, next) => {
  try {
    const result = await db.query(`
      SELECT b.id, b.version, b.is_active, b.notes, b.created_at, b.updated_at,
             i.name AS finished_item_name, i.item_code AS finished_item_code
      FROM bom b LEFT JOIN items i ON b.finished_item_id = i.id
      ORDER BY i.name ASC, CAST(b.version AS INTEGER) DESC
    `);
    return res.status(200).json({ success: true, boms: result.rows });
  } catch (e) { next(e); }
};

export const createBOM = async (req, res, next) => {
  const { finished_item_id, notes, items, is_active } = req.body;
  if (!finished_item_id || !items?.length) return res.status(400).json({ success: false, message: 'finished_item_id and at least 1 raw material required.' });
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const vRes = await client.query(`SELECT COALESCE(MAX(CAST(version AS INTEGER)), 0)::int AS mv FROM bom WHERE finished_item_id = $1`, [finished_item_id]);
    const nextVer = (vRes.rows[0].mv || 0) + 1;
    if (is_active) await client.query(`UPDATE bom SET is_active = FALSE WHERE finished_item_id = $1`, [finished_item_id]);
    const bomRes = await client.query(`INSERT INTO bom (finished_item_id, version, is_active, notes) VALUES ($1,$2,$3,$4) RETURNING *`, [finished_item_id, String(nextVer), is_active || false, notes]);
    const bomId = bomRes.rows[0].id;
    for (const item of items) await client.query(`INSERT INTO bom_items (bom_id, raw_material_id, qty_required, unit) VALUES ($1,$2,$3,$4)`, [bomId, item.raw_material_id, parseFloat(item.qty_required), item.unit]);
    await client.query('COMMIT');
    await logActivity(req.user.id, 'CREATE_BOM', 'production', bomId, req);
    return res.status(201).json({ success: true, bom: bomRes.rows[0] });
  } catch (e) { await client.query('ROLLBACK'); next(e); } finally { client.release(); }
};

export const getBOMById = async (req, res, next) => {
  const { id } = req.params;
  try {
    const bomRes = await db.query(`SELECT b.*, i.name AS finished_item_name, i.item_code AS finished_item_code, i.unit AS finished_item_unit FROM bom b LEFT JOIN items i ON b.finished_item_id = i.id WHERE b.id = $1`, [id]);
    if (!bomRes.rows.length) return res.status(404).json({ success: false, message: 'BOM not found.' });
    const itemsRes = await db.query(`SELECT bi.*, i.name AS material_name, i.item_code, i.current_stock FROM bom_items bi LEFT JOIN items i ON bi.raw_material_id = i.id WHERE bi.bom_id = $1`, [id]);
    return res.status(200).json({ success: true, bom: bomRes.rows[0], items: itemsRes.rows });
  } catch (e) { next(e); }
};

export const updateBOM = async (req, res, next) => {
  const { id } = req.params;
  const { version, is_active, items } = req.body;

  if (items !== undefined) {
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'BOM items array cannot be empty.' });
    }
    const seen = new Set();
    for (const item of items) {
      const qty = Number(item.qty_required);
      if (!item.raw_material_id || !Number.isFinite(qty) || qty <= 0 || !item.unit?.trim()) {
        return res.status(400).json({ success: false, message: 'Each BOM item requires raw_material_id, qty_required > 0, and unit.' });
      }
      if (seen.has(String(item.raw_material_id))) {
        return res.status(400).json({ success: false, message: 'Duplicate raw_material_id in BOM items.' });
      }
      seen.add(String(item.raw_material_id));
    }
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const bomRes = await client.query(`SELECT * FROM bom WHERE id = $1 FOR UPDATE`, [id]);
    if (bomRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'BOM not found.' });
    }
    const bom = bomRes.rows[0];
    if (items) {
      for (const item of items) {
        if (String(item.raw_material_id) === String(bom.finished_item_id)) {
          await client.query('ROLLBACK');
          return res.status(400).json({ success: false, message: 'raw_material_id cannot equal finished_item_id.' });
        }
      }
    }

    const updated = await client.query(`
      UPDATE bom
      SET version = COALESCE($1, version),
          is_active = COALESCE($2, is_active),
          updated_at = NOW()
      WHERE id = $3
      RETURNING *
    `, [version || null, typeof is_active === 'boolean' ? is_active : null, id]);

    if (items) {
      await client.query(`DELETE FROM bom_items WHERE bom_id = $1`, [id]);
      for (const item of items) {
        await client.query(`
          INSERT INTO bom_items (bom_id, raw_material_id, qty_required, unit)
          VALUES ($1, $2, $3, $4)
        `, [id, item.raw_material_id, Number(item.qty_required), item.unit.trim()]);
      }
    }

    await client.query('COMMIT');
    await logActivity(req.user.id, 'UPDATE_BOM', 'production', id, req);
    return res.status(200).json({ success: true, bom: updated.rows[0] });
  } catch (e) {
    await client.query('ROLLBACK');
    next(e);
  } finally {
    client.release();
  }
};

export const activateBOM = async (req, res, next) => {
  const { id } = req.params;
  try {
    const bomRes = await db.query(`SELECT * FROM bom WHERE id = $1`, [id]);
    if (!bomRes.rows.length) return res.status(404).json({ success: false, message: 'BOM not found.' });
    await db.query(`UPDATE bom SET is_active = FALSE WHERE finished_item_id = $1`, [bomRes.rows[0].finished_item_id]);
    await db.query(`UPDATE bom SET is_active = TRUE, updated_at = NOW() WHERE id = $1`, [id]);
    await logActivity(req.user.id, 'ACTIVATE_BOM', 'production', id, req);
    return res.status(200).json({ success: true, message: 'BOM version activated.' });
  } catch (e) { next(e); }
};

// WORK ORDERS
export const getWorkOrders = async (req, res, next) => {
  try {
    const { status, startDate, endDate } = req.query;
    const params = []; const wc = [];
    if (status) { params.push(status); wc.push(`wo.status = $${params.length}`); }
    if (startDate) { params.push(startDate); wc.push(`wo.planned_start >= $${params.length}::date`); }
    if (endDate) { params.push(endDate); wc.push(`wo.planned_start <= $${params.length}::date`); }
    const where = wc.length ? `WHERE ${wc.join(' AND ')}` : '';
    const result = await db.query(`
      SELECT wo.id, wo.wo_no, wo.planned_qty, wo.produced_qty, wo.planned_start, wo.planned_end,
             wo.actual_start, wo.actual_end, wo.status, wo.created_at,
                  i.name AS finished_item_name, i.item_code AS finished_item_code, b.version AS bom_version,
                  so.order_no AS sales_order_no, a.name AS asset_name, a.status AS asset_status
      FROM work_orders wo
      LEFT JOIN bom b ON wo.bom_id = b.id LEFT JOIN items i ON b.finished_item_id = i.id
      LEFT JOIN sales_orders so ON wo.sales_order_id = so.id
                LEFT JOIN assets a ON wo.asset_id = a.id
      ${where} ORDER BY wo.planned_start ASC, wo.created_at DESC
    `, params);
    return res.status(200).json({ success: true, workOrders: result.rows });
  } catch (e) { next(e); }
};

export const createWorkOrder = async (req, res, next) => {
  const { bom_id, sales_order_id, asset_id, planned_qty, planned_start, planned_end } = req.body;
  if (!bom_id || !planned_qty || planned_qty <= 0) return res.status(400).json({ success: false, message: 'bom_id and planned_qty > 0 required.' });
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const assetWarning = await getAssetWarning(client, asset_id);
    if (assetWarning?.missing) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Selected asset not found.' });
    }
    const woNo = await generateDocNumber(client, 'WO');
    const bomItemsRes = await client.query(`
      SELECT bi.raw_material_id, bi.qty_required, bi.unit, i.name AS material_name, i.item_code, i.current_stock
      FROM bom_items bi LEFT JOIN items i ON bi.raw_material_id = i.id WHERE bi.bom_id = $1
    `, [bom_id]);
    const materialPlan = bomItemsRes.rows.map(m => {
      const required = parseFloat(m.qty_required) * parseFloat(planned_qty);
      const available = parseFloat(m.current_stock);
      return { item_id: m.raw_material_id, material_name: m.material_name, item_code: m.item_code, unit: m.unit, required_qty: required, available_qty: available, shortage: Math.max(0, required - available), status: available >= required ? 'OK' : 'Shortage' };
    });
    const woRes = await client.query(`
      INSERT INTO work_orders (wo_no, bom_id, sales_order_id, asset_id, planned_qty, planned_start, planned_end, status, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,'Pending',$8) RETURNING *
    `, [woNo, bom_id, sales_order_id || null, asset_id || null, planned_qty, planned_start || null, planned_end || null, req.user.id]);
    await client.query('COMMIT');
    await logActivity(req.user.id, 'CREATE_WORK_ORDER', 'production', woRes.rows[0].id, req);
    return res.status(201).json({ success: true, workOrder: woRes.rows[0], materialPlan, hasShortages: materialPlan.some(m => m.status === 'Shortage'), warning: assetWarning });
  } catch (e) { await client.query('ROLLBACK'); next(e); } finally { client.release(); }
};

export const createWorkOrderFromSalesOrder = async (req, res, next) => {
  const { soId } = req.params;
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const orderRes = await client.query(`
      SELECT so.id, so.order_no, soi.item_id, soi.qty, b.id AS bom_id,
             b.version AS bom_version, i.name AS finished_item_name
      FROM sales_orders so
      JOIN sales_order_items soi ON soi.order_id = so.id
      JOIN bom b ON b.finished_item_id = soi.item_id AND b.is_active = TRUE
      JOIN items i ON i.id = soi.item_id
      WHERE so.id = $1 AND so.status NOT IN ('Cancelled', 'Delivered')
      ORDER BY soi.created_at
      LIMIT 1
    `, [soId]);
    if (!orderRes.rows.length) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Sales Order has no open line with an active BOM.' });
    }

    const source = orderRes.rows[0];
    const woNo = await generateDocNumber(client, 'WO');
    const bomItemsRes = await client.query(`
      SELECT bi.raw_material_id, bi.qty_required, bi.unit, i.name AS material_name,
             i.item_code, i.current_stock
      FROM bom_items bi
      LEFT JOIN items i ON i.id = bi.raw_material_id
      WHERE bi.bom_id = $1
    `, [source.bom_id]);
    const plannedQty = parseFloat(source.qty);
    const materialPlan = bomItemsRes.rows.map(material => {
      const requiredQty = parseFloat(material.qty_required) * plannedQty;
      const availableQty = parseFloat(material.current_stock || 0);
      return {
        item_id: material.raw_material_id,
        material_name: material.material_name,
        item_code: material.item_code,
        unit: material.unit,
        required_qty: requiredQty,
        available_qty: availableQty,
        shortage: Math.max(0, requiredQty - availableQty),
        status: availableQty >= requiredQty ? 'OK' : 'Shortage'
      };
    });

    const woRes = await client.query(`
      INSERT INTO work_orders (wo_no, bom_id, sales_order_id, planned_qty, status, created_by)
      VALUES ($1, $2, $3, $4, 'Pending', $5)
      RETURNING *
    `, [woNo, source.bom_id, soId, plannedQty, req.user.id]);
    await client.query('COMMIT');
    await logActivity(req.user.id, 'CREATE_WORK_ORDER_FROM_SALES_ORDER', 'production', woRes.rows[0].id, req);
    return res.status(201).json({
      success: true,
      workOrder: { ...woRes.rows[0], bom_version: source.bom_version, finished_item_name: source.finished_item_name },
      materialPlan,
      hasShortages: materialPlan.some(material => material.status === 'Shortage')
    });
  } catch (e) { await client.query('ROLLBACK'); next(e); } finally { client.release(); }
};

export const getWorkOrderById = async (req, res, next) => {
  const { id } = req.params;
  try {
    const woRes = await db.query(`
            SELECT wo.*, b.version AS bom_version, i.name AS finished_item_name, i.item_code AS finished_item_code,
              i.unit AS finished_item_unit, so.order_no AS sales_order_no, u.name AS created_by_name,
              a.name AS asset_name, a.status AS asset_status
      FROM work_orders wo LEFT JOIN bom b ON wo.bom_id = b.id LEFT JOIN items i ON b.finished_item_id = i.id
            LEFT JOIN sales_orders so ON wo.sales_order_id = so.id LEFT JOIN users u ON wo.created_by = u.id
            LEFT JOIN assets a ON wo.asset_id = a.id WHERE wo.id = $1
    `, [id]);
    if (!woRes.rows.length) return res.status(404).json({ success: false, message: 'Work Order not found.' });
    const wo = woRes.rows[0];
    const planRes = await db.query(`
      SELECT bi.raw_material_id AS item_id, bi.qty_required, bi.unit, i.name AS material_name, i.item_code, i.current_stock,
             (bi.qty_required * $2) AS total_required,
             COALESCE((SELECT SUM(mc.qty_issued) FROM material_consumption mc WHERE mc.work_order_id = $1 AND mc.item_id = bi.raw_material_id), 0) AS total_issued
      FROM bom_items bi LEFT JOIN items i ON bi.raw_material_id = i.id WHERE bi.bom_id = $3
    `, [id, wo.planned_qty, wo.bom_id]);
    const consumptionRes = await db.query(`
      SELECT mc.id, mc.qty_issued, mc.issued_at, i.name AS material_name, i.item_code, i.unit, u.name AS issued_by
      FROM material_consumption mc LEFT JOIN items i ON mc.item_id = i.id LEFT JOIN users u ON mc.issued_by = u.id
      WHERE mc.work_order_id = $1 ORDER BY mc.issued_at DESC
    `, [id]);
    const costRes = await db.query(`SELECT * FROM production_costs WHERE work_order_id = $1`, [id]);
    return res.status(200).json({ success: true, workOrder: wo, materialPlan: planRes.rows, consumption: consumptionRes.rows, costing: costRes.rows[0] || null });
  } catch (e) { next(e); }
};

export const startWorkOrder = async (req, res, next) => {
  const { id } = req.params;
  try {
    const resWo = await db.query(`
      UPDATE work_orders
      SET status = 'In Progress',
          actual_start = COALESCE(actual_start, NOW()),
          updated_at = NOW()
      WHERE id = $1 AND status = 'Pending'
      RETURNING *
    `, [id]);
    if (resWo.rows.length === 0) {
      return res.status(400).json({ success: false, message: 'Work order must be in Pending status to start.' });
    }
    await logActivity(req.user.id, 'START_WO', 'production', id, req);
    return res.status(200).json({ success: true, work_order: resWo.rows[0] });
  } catch (e) { next(e); }
};

export const completeWorkOrder = async (req, res, next) => {
  const { id } = req.params;
  const { produced_qty } = req.body;

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const woRes = await client.query(`SELECT * FROM work_orders WHERE id = $1 FOR UPDATE`, [id]);
    if (woRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Work order not found.' });
    }
    const wo = woRes.rows[0];
    if (wo.status !== 'In Progress') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Only In Progress work orders can be completed.' });
    }

    const qty = produced_qty !== undefined && produced_qty !== null ? Number(produced_qty) : parseFloat(wo.planned_qty);
    const maxAllowed = parseFloat(wo.planned_qty) * 1.1;
    if (!Number.isFinite(qty) || qty <= 0 || qty > maxAllowed + 1e-9) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: `produced_qty must be > 0 and <= ${maxAllowed.toFixed(4)}.` });
    }

    const updated = await client.query(`
      UPDATE work_orders
      SET status = 'Completed', produced_qty = $1, actual_end = NOW(), updated_at = NOW()
      WHERE id = $2
      RETURNING *
    `, [qty, id]);

    await client.query('COMMIT');
    await logActivity(req.user.id, 'COMPLETE_WO', 'production', id, req);
    return res.status(200).json({ success: true, work_order: updated.rows[0] });
  } catch (e) {
    await client.query('ROLLBACK');
    next(e);
  } finally {
    client.release();
  }
};

export const cancelWorkOrder = async (req, res, next) => {
  const { id } = req.params;
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const woRes = await client.query(`SELECT * FROM work_orders WHERE id = $1 FOR UPDATE`, [id]);
    if (woRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Work order not found.' });
    }
    const wo = woRes.rows[0];
    if (wo.status === 'Completed' || wo.status === 'Cancelled') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: `Cannot cancel a ${wo.status} work order.` });
    }

    const qcCheck = await client.query(`SELECT 1 FROM qc_final WHERE work_order_id = $1 LIMIT 1`, [id]);
    if (qcCheck.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Cannot cancel work order with produced stock in QC.' });
    }

    const consumptions = await client.query(
      `SELECT item_id, SUM(qty_issued)::float AS total_issued FROM material_consumption WHERE work_order_id = $1 GROUP BY item_id ORDER BY item_id`,
      [id]
    );
    for (const row of consumptions.rows) {
      if (row.total_issued > 0) {
        await client.query(`SELECT id FROM items WHERE id = $1 FOR UPDATE`, [row.item_id]);
        await client.query(
          `UPDATE items SET current_stock = current_stock + $1, updated_at = NOW() WHERE id = $2`,
          [row.total_issued, row.item_id]
        );
        await client.query(`
          INSERT INTO stock_transactions (item_id, transaction_type, qty, reference_type, reference_id, date, notes, created_by)
          VALUES ($1, 'IN', $2, 'WO Cancel', $3, CURRENT_DATE, $4, $5)
        `, [row.item_id, row.total_issued, id, `WO Cancel: ${wo.wo_no}`, req.user.id]);
      }
    }

    const updated = await client.query(
      `UPDATE work_orders SET status = 'Cancelled', updated_at = NOW() WHERE id = $1 RETURNING *`,
      [id]
    );

    await client.query('COMMIT');
    await logActivity(req.user.id, 'CANCEL_WO', 'production', id, req);
    return res.status(200).json({ success: true, work_order: updated.rows[0] });
  } catch (e) {
    await client.query('ROLLBACK');
    next(e);
  } finally {
    client.release();
  }
};

// MATERIAL CONSUMPTION
export const issueToWorkOrder = async (req, res, next) => {
  const { work_order_id, item_id, qty_issued, over_issue_reason } = req.body;
  const qty = Number(qty_issued);
  if (!work_order_id || !item_id || !Number.isFinite(qty) || qty <= 0) {
    return res.status(400).json({ success: false, message: 'work_order_id, item_id, and qty_issued > 0 are required.' });
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    const woRes = await client.query(`SELECT * FROM work_orders WHERE id = $1 FOR UPDATE`, [work_order_id]);
    if (woRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Work order not found.' });
    }
    const wo = woRes.rows[0];
    if (!['Pending', 'In Progress'].includes(wo.status)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: `Cannot issue materials to a ${wo.status} work order.` });
    }

    const bomItemRes = await client.query(
      `SELECT qty_required FROM bom_items WHERE bom_id = $1 AND raw_material_id = $2`,
      [wo.bom_id, item_id]
    );
    if (bomItemRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Item is not in the work order BOM.' });
    }

    const requiredTotal = parseFloat(bomItemRes.rows[0].qty_required) * parseFloat(wo.planned_qty);
    const issuedSoFarRes = await client.query(
      `SELECT COALESCE(SUM(qty_issued), 0)::float AS issued FROM material_consumption WHERE work_order_id = $1 AND item_id = $2`,
      [work_order_id, item_id]
    );
    const issuedSoFar = issuedSoFarRes.rows[0].issued;
    const remaining = Math.max(0, requiredTotal - issuedSoFar);

    if (qty > remaining + 1e-9) {
      const canApproveOverIssue = Array.isArray(req.user?.roles) && req.user.roles.includes('Admin')
        || (Array.isArray(req.user?.permissions) && req.user.permissions.some((p) => p.module_name === 'production' && p.action === 'approve'));
      const maxWithOver = requiredTotal * 1.1 - issuedSoFar;
      if (!over_issue_reason || !canApproveOverIssue || qty > maxWithOver + 1e-9) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          message: `Requested qty (${qty}) exceeds remaining BOM requirement (${remaining.toFixed(4)}).`
        });
      }
    }

    const stockRes = await client.query(
      `SELECT id, current_stock, avg_cost, name FROM items WHERE id = $1 FOR UPDATE`,
      [item_id]
    );
    if (stockRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Item not found.' });
    }
    const item = stockRes.rows[0];
    if (qty > parseFloat(item.current_stock)) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        message: `Insufficient stock for ${item.name}. Available: ${item.current_stock}, Requested: ${qty}`
      });
    }

    const unitCost = parseFloat(item.avg_cost) || 0;
    const mcRes = await client.query(`
      INSERT INTO material_consumption (work_order_id, item_id, qty_issued, unit_cost, issued_by, issued_at)
      VALUES ($1, $2, $3, $4, $5, NOW())
      RETURNING *
    `, [work_order_id, item_id, qty, unitCost, req.user.id]);

    await client.query(`
      INSERT INTO stock_transactions (item_id, transaction_type, qty, reference_type, reference_id, date, notes, created_by)
      VALUES ($1, 'OUT', $2, 'WorkOrder', $3, CURRENT_DATE, $4, $5)
    `, [item_id, qty, work_order_id, over_issue_reason ? `WO Issue (Over-issue: ${over_issue_reason})` : `WO Issue: ${wo.wo_no}`, req.user.id]);

    await client.query(
      `UPDATE items SET current_stock = current_stock - $1, updated_at = NOW() WHERE id = $2`,
      [qty, item_id]
    );

    await client.query('COMMIT');
    await logActivity(req.user.id, 'ISSUE_TO_WO', 'production', work_order_id, req);
    return res.status(201).json({ success: true, consumption: mcRes.rows[0] });
  } catch (e) {
    await client.query('ROLLBACK');
    next(e);
  } finally {
    client.release();
  }
};

export const getConsumptionByWO = async (req, res, next) => {
  const { woId } = req.params;
  try {
    const result = await db.query(`
      SELECT mc.id, mc.qty_issued, mc.issued_at, i.name AS material_name, i.item_code, i.unit, u.name AS issued_by
      FROM material_consumption mc LEFT JOIN items i ON mc.item_id = i.id LEFT JOIN users u ON mc.issued_by = u.id
      WHERE mc.work_order_id = $1 ORDER BY mc.issued_at DESC
    `, [woId]);
    return res.status(200).json({ success: true, consumption: result.rows });
  } catch (e) { next(e); }
};

// COSTING
export const getCosting = async (req, res, next) => {
  const { woId } = req.params;
  try {
    const result = await db.query(`SELECT * FROM production_costs WHERE work_order_id = $1`, [woId]);
    return res.status(200).json({ success: true, costing: result.rows[0] || null });
  } catch (e) { next(e); }
};

export const updateCosting = async (req, res, next) => {
  const { woId } = req.params;
  const { labor_cost, overhead_cost } = req.body;
  try {
    const existing = await db.query(`SELECT * FROM production_costs WHERE work_order_id = $1`, [woId]);
    const matCost = parseFloat(existing.rows[0]?.material_cost || 0);
    const labor = parseFloat(labor_cost || 0);
    const overhead = parseFloat(overhead_cost || 0);
    const total = matCost + labor + overhead;
    const result = await db.query(`
      INSERT INTO production_costs (work_order_id, material_cost, labor_cost, overhead_cost, total_cost) VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (work_order_id) DO UPDATE SET labor_cost = $3, overhead_cost = $4, total_cost = $5, updated_at = NOW() RETURNING *
    `, [woId, matCost, labor, overhead, total]);
    return res.status(200).json({ success: true, costing: result.rows[0] });
  } catch (e) { next(e); }
};
