/**
 * Allowed status transitions for Quotations, Sales Orders, and Invoices.
 */

export const QUOTATION_TRANSITIONS = {
  Draft: ['Sent'],
  Sent: ['Approved', 'Rejected'],
  Approved: ['Accepted'],
  Rejected: [],
  Accepted: []
};

export const SALES_ORDER_TRANSITIONS = {
  Pending: ['Processing', 'Cancelled'],
  Processing: ['Completed', 'Cancelled'],
  Completed: ['Delivered'],
  Delivered: [],
  Cancelled: []
};

export const INVOICE_TRANSITIONS = {
  Draft: ['Unpaid'],
  Unpaid: ['Partially Paid', 'Paid', 'Voided'],
  'Partially Paid': ['Paid'],
  Paid: [],
  Voided: []
};

export const PO_TRANSITIONS = {
  Draft: ['Submitted', 'Ordered', 'Cancelled'],
  Submitted: ['Ordered', 'Rejected', 'Cancelled'],
  Rejected: ['Draft'],
  Ordered: ['Partially Received', 'Completed', 'Cancelled', 'Closed Short'],
  'Partially Received': ['Completed', 'Closed Short'],
  Completed: [],
  Cancelled: [],
  'Closed Short': []
};

export const assertTransition = (table, currentStatus, nextStatus) => {
  const allowed = table[currentStatus] || [];
  if (!allowed.includes(nextStatus)) {
    const err = new Error(
      `Illegal status transition from '${currentStatus}' to '${nextStatus}'. Allowed next states: ${allowed.length ? allowed.join(', ') : 'none'}.`
    );
    err.statusCode = 409;
    err.allowedNextStates = allowed;
    throw err;
  }
};

export default {
  QUOTATION_TRANSITIONS,
  SALES_ORDER_TRANSITIONS,
  INVOICE_TRANSITIONS,
  PO_TRANSITIONS,
  assertTransition
};
