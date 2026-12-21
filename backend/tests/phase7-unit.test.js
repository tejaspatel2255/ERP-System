import { describe, it, expect } from 'vitest';
import { toPaise, fromPaise, computeLineTotals } from '../utils/money.js';
import { QUOTATION_TRANSITIONS, PO_TRANSITIONS, assertTransition } from '../utils/stateMachine.js';
import { validatePasswordPolicy, generateTempPassword } from '../utils/passwordPolicy.js';
import { parsePagination } from '../utils/pagination.js';

describe('Phase 7 Core Unit Tests', () => {
  it('validates money math in integer paise', () => {
    expect(toPaise('33.33') + toPaise('33.33') + toPaise('33.34')).toBe(10000);
    expect(fromPaise(10000)).toBe('100.00');
    expect(() => toPaise('abc')).toThrow();
    expect(() => toPaise('10.999')).toThrow();
    const line = computeLineTotals({ qty: 3, unit_price: '10.00', discount: '0', tax_pct: 18 });
    expect(line.taxPaise).toBe(540);
    expect(line.lineTotalPaise).toBe(3540);
  });

  it('enforces state machine transitions', () => {
    expect(() => assertTransition(QUOTATION_TRANSITIONS, 'Accepted', 'Approved')).toThrow();
    expect(() => assertTransition(PO_TRANSITIONS, 'Draft', 'Approved')).toThrow();
    expect(() => assertTransition(PO_TRANSITIONS, 'Draft', 'Submitted')).not.toThrow();
  });

  it('enforces password policy and temp password generation', () => {
    expect(validatePasswordPolicy('short1').valid).toBe(false);
    expect(validatePasswordPolicy('password123').valid).toBe(true);
    const temp = generateTempPassword();
    expect(temp.length).toBe(16);
    expect(validatePasswordPolicy(temp).valid).toBe(true);
  });

  it('clamps pagination limits', () => {
    const p = parsePagination({ query: { page: '0', limit: '100000' } }, { defaultLimit: 25, maxLimit: 100 });
    expect(p.page).toBe(1);
    expect(p.limit).toBe(100);
    expect(p.offset).toBe(0);
  });
});
