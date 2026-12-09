import { describe, expect, it } from 'vitest';
import {
  allowedTransitions,
  buildPassToken,
  canTransition,
  formatINR,
  isTerminal,
  orbitIndex,
  passWindow,
  slotStartOf,
  verifyPassToken,
} from './index.js';

const SECRET = 'a3f1c2d4e5b6978877665544332211ffeeddccbbaa99887766554433221100aa';

describe('order state machine', () => {
  it('lets the kitchen walk an order through the orbit', () => {
    expect(canTransition('PLACED', 'ACCEPTED', 'merchant')).toBe(true);
    expect(canTransition('ACCEPTED', 'PREPARING', 'merchant')).toBe(true);
    expect(canTransition('PREPARING', 'PACKED', 'merchant')).toBe(true);
    expect(canTransition('PACKED', 'READY', 'merchant')).toBe(true);
    expect(canTransition('READY', 'COLLECTED', 'merchant')).toBe(true);
  });

  it('stops diners from moving kitchen states', () => {
    expect(canTransition('PLACED', 'ACCEPTED', 'diner')).toBe(false);
    expect(allowedTransitions('PREPARING', 'diner')).toEqual([]);
  });

  it('only lets the system confirm payment', () => {
    expect(canTransition('PENDING_PAYMENT', 'PLACED', 'diner')).toBe(false);
    expect(canTransition('PENDING_PAYMENT', 'PLACED', 'system')).toBe(true);
  });

  it('knows terminal states and orbit positions', () => {
    expect(isTerminal('COLLECTED')).toBe(true);
    expect(isTerminal('READY')).toBe(false);
    expect(orbitIndex('PREPARING')).toBe(2);
    expect(orbitIndex('PENDING_PAYMENT')).toBe(-1);
  });
});

describe('rotating pickup pass', () => {
  const now = 1_800_000_000_000;

  it('verifies a fresh token', () => {
    const token = buildPassToken(SECRET, 'order-1', passWindow(now));
    expect(verifyPassToken(SECRET, token, now)).toBe(true);
  });

  it('tolerates one window of clock skew but not two', () => {
    const token = buildPassToken(SECRET, 'order-1', passWindow(now));
    expect(verifyPassToken(SECRET, token, now + 30_000)).toBe(true);
    expect(verifyPassToken(SECRET, token, now + 61_000)).toBe(false);
  });

  it('rejects tampering and the wrong secret', () => {
    const token = buildPassToken(SECRET, 'order-1', passWindow(now));
    expect(verifyPassToken(SECRET, token.replace('order-1', 'order-2'), now)).toBe(false);
    expect(verifyPassToken(SECRET.replace('a3', 'b3'), token, now)).toBe(false);
    expect(verifyPassToken(SECRET, 'garbage', now)).toBe(false);
  });
});

describe('formatting', () => {
  it('formats paise as rupees', () => {
    expect(formatINR(3000)).toBe('₹30');
    expect(formatINR(14950)).toBe('₹149.50');
  });

  it('floors to 10-minute slots', () => {
    const s = slotStartOf(new Date('2026-12-09T07:37:12Z'));
    expect(s.toISOString()).toBe('2026-12-09T07:30:00.000Z');
  });
});
