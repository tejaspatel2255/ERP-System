/**
 * Phase 5 Purchase Workflow, Approval Controls & Vendor Invoices Acceptance Checks
 * Run against a local server: node backend/scripts/phase5-check.js
 */
import { PO_TRANSITIONS, assertTransition } from '../utils/stateMachine.js';

const run = async () => {
  // Check 3: Approving a Draft PO or submitting an Ordered PO throws 409
  let draftApproveBlocked = false;
  try {
    assertTransition(PO_TRANSITIONS, 'Draft', 'Approved');
  } catch (err) {
    draftApproveBlocked = err.statusCode === 409;
  }
  console.log(`${draftApproveBlocked ? 'PASS' : 'FAIL'} - 3a. Approving Draft PO throws 409`);

  let orderedSubmitBlocked = false;
  try {
    assertTransition(PO_TRANSITIONS, 'Ordered', 'Submitted');
  } catch (err) {
    orderedSubmitBlocked = err.statusCode === 409;
  }
  console.log(`${orderedSubmitBlocked ? 'PASS' : 'FAIL'} - 3b. Submitting Ordered PO throws 409`);
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
