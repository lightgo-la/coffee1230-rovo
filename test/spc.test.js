import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCpCpk,
  extractTextFromAdf,
  parseNumberList,
  parseSpecFromText,
} from '../src/spc.js';

test('calculateCpCpk computes accurate Cp, Cpk, mean, and stdDev for capable process', () => {
  // Known dataset: [9.9, 10.0, 10.1, 10.0, 10.0] -> mean=10.0, s=sqrt(0.02/4)=0.070710678...
  const result = calculateCpCpk({
    measurements: [9.9, 10.0, 10.1, 10.0, 10.0],
    usl: 10.5,
    lsl: 9.5,
  });

  assert.equal(result.count, 5);
  assert.equal(result.mean, 10);
  assert.ok(Math.abs(result.stdDev - 0.070711) < 1e-5);
  assert.ok(Math.abs(result.cp - 2.357) < 0.002);
  assert.ok(Math.abs(result.cpk - 2.357) < 0.002);
  assert.equal(result.outOfSpecCount, 0);
  assert.equal(result.capabilityStatus, 'EXCELLENT');
  assert.equal(result.ncrRecommended, false);
});

test('calculateCpCpk detects off-center process (Cp high, Cpk low) and recommends NCR', () => {
  const result = calculateCpCpk({
    measurements: [10.35, 10.4, 10.42, 10.38, 10.45],
    usl: 10.5,
    lsl: 9.5,
  });

  assert.ok(result.cp > 2.0);
  assert.ok(result.cpk < 1.0);
  assert.equal(result.outOfSpecCount, 0);
  assert.equal(result.capabilityStatus, 'NOT_CAPABLE');
  assert.equal(result.severity, 'CRITICAL');
  assert.equal(result.ncrRecommended, true);
});

test('calculateCpCpk detects out-of-spec values even when Cpk might otherwise look borderline', () => {
  const result = calculateCpCpk({
    measurements: [10.0, 10.1, 9.9, 10.0, 10.6],
    usl: 10.5,
    lsl: 9.5,
  });

  assert.equal(result.outOfSpecCount, 1);
  assert.deepEqual(result.outOfSpecValues, [10.6]);
  assert.equal(result.capabilityStatus, 'OUT_OF_SPEC');
  assert.equal(result.ncrRecommended, true);
});

test('calculateCpCpk supports one-sided specification limits (USL only or LSL only)', () => {
  const uslOnly = calculateCpCpk({
    measurements: [1.0, 1.2, 1.1, 0.9, 1.0],
    usl: 2.0,
  });
  assert.equal(uslOnly.cp, null);
  assert.equal(uslOnly.cpl, null);
  assert.ok(uslOnly.cpu > 1.67);
  assert.equal(uslOnly.cpk, uslOnly.cpu);

  const lslOnly = calculateCpCpk({
    measurements: [9.8, 10.0, 10.1, 9.9, 10.0],
    lsl: 9.0,
  });
  assert.equal(lslOnly.cp, null);
  assert.equal(lslOnly.cpu, null);
  assert.ok(lslOnly.cpl > 1.67);
  assert.equal(lslOnly.cpk, lslOnly.cpl);
});

test('calculateCpCpk handles zero variation safely without NaN or Infinity', () => {
  const inSpec = calculateCpCpk({
    measurements: [10.0, 10.0, 10.0, 10.0],
    usl: 10.5,
    lsl: 9.5,
  });
  assert.equal(inSpec.zeroVariation, true);
  assert.equal(inSpec.cp, null);
  assert.equal(inSpec.cpk, null);
  assert.equal(inSpec.capabilityStatus, 'CAPABLE_ZERO_VARIATION');
  assert.equal(inSpec.ncrRecommended, false);

  const outSpec = calculateCpCpk({
    measurements: [11.0, 11.0, 11.0],
    usl: 10.5,
    lsl: 9.5,
  });
  assert.equal(outSpec.capabilityStatus, 'OUT_OF_SPEC');
  assert.equal(outSpec.ncrRecommended, true);
});

test('calculateCpCpk validates invalid inputs clearly', () => {
  assert.throws(() => calculateCpCpk({ measurements: [10.0], usl: 10.5, lsl: 9.5 }), /At least 2/);
  assert.throws(() => calculateCpCpk({ measurements: [10.0, 10.1] }), /At least one specification limit/);
  assert.throws(() => calculateCpCpk({ measurements: [10.0, 10.1], usl: 9.5, lsl: 10.5 }), /greater than LSL/);
});

test('extractTextFromAdf and parseSpecFromText parse English and Korean Jira ADF content', () => {
  const adf = {
    type: 'doc',
    version: 1,
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: '규격상한: 10.5' }] },
      { type: 'paragraph', content: [{ type: 'text', text: '규격하한: 9.5' }] },
      { type: 'paragraph', content: [{ type: 'text', text: '측정값: 10.1, 10.2, 9.9, 10.0' }] },
    ],
  };

  const text = extractTextFromAdf(adf);
  const parsed = parseSpecFromText(text);

  assert.equal(parsed.usl, 10.5);
  assert.equal(parsed.lsl, 9.5);
  assert.deepEqual(parsed.measurements, [10.1, 10.2, 9.9, 10.0]);
});

test('parseNumberList parses mixed delimiters and brackets', () => {
  assert.deepEqual(parseNumberList('[10.1, 10.2; 9.8 10.0\n9.95]'), [10.1, 10.2, 9.8, 10.0, 9.95]);
});
