/**
 * Phase 4 Sales, Invoicing, Payments & Money Handling Acceptance Checks
 * Run against a local server: node backend/scripts/phase4-check.js
 */
import { toPaise, fromPaise, computeLineTotals } from '../utils/money.js';
import { QUOTATION_TRANSITIONS, assertTransition } from '../utils/stateMachine.js';

const run = async () => {
  // 1. Invalid monetary values rejected
  const badValues = ['abc', '', '-5', '10.999', 1e308];
  let allRejected = true;
  for (const val of badValues) {
    try {
      toPaise(val, { allowNegative: false, allowZero: false });
      allRejected = false;
    } catch (err) {
      if (err.statusCode !== 400) allRejected = false;
    }
  }
  console.log(`${allRejected ? 'PASS' : 'FAIL'} - 1. Invalid monetary values rejected with 400`);

  // 2. Paise math: 33.33 + 33.33 + 33.34 = 100.00
  const sum = toPaise('33.33') + toPaise('33.33') + toPaise('33.34');
  console.log(`${sum === 10000 && fromPaise(sum) === '100.00' ? 'PASS' : 'FAIL'} - 2. 33.33 + 33.33 + 33.34 = 100.00`);

  // 5. Re-approving a quotation after Accepted throws 409
  let transitionBlocked = false;
  try {
    assertTransition(QUOTATION_TRANSITIONS, 'Accepted', 'Approved');
  } catch (err) {
    transitionBlocked = err.statusCode === 409;
  }
  console.log(`${transitionBlocked ? 'PASS' : 'FAIL'} - 5. Re-approving Accepted quotation throws 409`);

  // Line math check
  const line = computeLineTotals({ qty: 3, unit_price: '10.00', discount: '0', tax_pct: 18 });
  console.log(`${line.taxPaise === 540 && line.lineTotalPaise === 3540 ? 'PASS' : 'FAIL'} - Line math precision check`);
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
