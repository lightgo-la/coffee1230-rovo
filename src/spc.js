/**
 * Statistical Process Control (SPC) utilities and Jira ADF text parsers.
 *
 * This module contains pure JavaScript functions with no Forge runtime
 * dependencies so they can be executed directly in unit tests as well as
 * inside Forge backend functions.
 */

const BLOCK_NODE_TYPES = new Set([
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'listItem',
  'blockquote',
  'codeBlock',
  'tableRow',
  'panel',
]);

/**
 * Recursively extracts plain text from a Jira Atlassian Document Format (ADF) node.
 *
 * Jira Cloud REST API v3 returns issue descriptions and comments as ADF JSON
 * trees rather than plain strings. Walking the tree preserves line breaks
 * between paragraphs, list items, and table cells so key/value lines remain
 * easy to parse.
 *
 * @param {object|string|null|undefined} node - An ADF node or plain string.
 * @returns {string} Extracted plain text.
 */
export function extractTextFromAdf(node) {
  if (!node) {
    return '';
  }

  if (typeof node === 'string') {
    return node;
  }

  if (node.type === 'text') {
    return node.text || '';
  }

  if (node.type === 'hardBreak') {
    return '\n';
  }

  if (!Array.isArray(node.content)) {
    return '';
  }

  const parts = node.content.map((child) => extractTextFromAdf(child));
  const separator = node.type === 'tableRow' ? ' | ' : '';
  const joined = parts.join(separator);

  if (BLOCK_NODE_TYPES.has(node.type)) {
    return `${joined}\n`;
  }

  return joined;
}

/**
 * Parses a string containing numeric measurement values into a finite number array.
 *
 * Supports comma, semicolon, whitespace, newline, pipe, and bracketed list
 * formats (for example: "10.1, 10.2, 9.9" or "[10.1; 10.2; 9.9]").
 *
 * @param {string|number[]|null|undefined} input - Raw measurement string or array.
 * @returns {number[]} Array of parsed finite numbers.
 */
export function parseNumberList(input) {
  if (Array.isArray(input)) {
    return input.map(Number).filter((value) => Number.isFinite(value));
  }

  if (typeof input !== 'string') {
    return [];
  }

  const matches = input.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g);
  if (!matches) {
    return [];
  }

  return matches.map(Number).filter((value) => Number.isFinite(value));
}

/**
 * Extracts a single labeled numeric value (such as USL, LSL, or Target) from text.
 *
 * @param {string} text - Plain text from a Jira issue.
 * @param {RegExp} labelPattern - Pattern matching the field label.
 * @returns {number|null} Parsed finite number or null if not found.
 */
function extractLabeledNumber(text, labelPattern) {
  const match = text.match(labelPattern);
  if (!match || match[1] === undefined) {
    return null;
  }

  const parsed = Number(match[1]);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Parses specification limits (USL, LSL, Target) and measurement values from
 * Jira issue text (summary, description, and comments).
 *
 * Supports both English and Korean labels, for example:
 *   USL: 10.5
 *   LSL: 9.5
 *   Measurements: 10.1, 10.2, 9.9, 10.0, 10.3
 *
 * @param {string} rawText - Combined text extracted from a Jira issue.
 * @returns {{ usl: number|null, lsl: number|null, target: number|null, measurements: number[] }}
 */
export function parseSpecFromText(rawText) {
  const text = typeof rawText === 'string' ? rawText : '';

  const usl = extractLabeledNumber(
    text,
    /(?:USL|Upper\s*Spec(?:ification)?\s*Limit|규격\s*상한|상한치?)\s*[:=]\s*([+-]?(?:\d+\.?\d*|\.\d+))/i
  );

  const lsl = extractLabeledNumber(
    text,
    /(?:LSL|Lower\s*Spec(?:ification)?\s*Limit|규격\s*하한|하한치?)\s*[:=]\s*([+-]?(?:\d+\.?\d*|\.\d+))/i
  );

  const target = extractLabeledNumber(
    text,
    /(?:Target|Nominal|목표치?|중심값)\s*[:=]\s*([+-]?(?:\d+\.?\d*|\.\d+))/i
  );

  // First try an explicit labeled measurements block (single-line or multi-line until blank line or next label).
  const labeledMatch = text.match(
    /(?:Measurements?|Samples?|Values?|Data|측정값|측정\s*데이터|측정치)\s*[:=]\s*([\s\S]*?)(?:\n\s*\n|\n\s*(?:USL|LSL|Target|Nominal|규격\s*상한|규격\s*하한|상한|하한|목표)\s*[:=]|$)/i
  );

  if (labeledMatch && labeledMatch[1]) {
    const labeledNumbers = parseNumberList(labeledMatch[1]);
    if (labeledNumbers.length > 0) {
      return { usl, lsl, target, measurements: labeledNumbers };
    }
  }

  // Fallback: collect numbers from lines that do not define USL/LSL/Target metadata.
  const remainingLines = text
    .split(/\r?\n/)
    .filter(
      (line) =>
        !/^\s*(?:USL|LSL|Target|Nominal|Upper\s*Spec|Lower\s*Spec|규격\s*상한|규격\s*하한|상한|하한|목표)/i.test(
          line
        )
    )
    .join('\n');

  return {
    usl,
    lsl,
    target,
    measurements: parseNumberList(remainingLines),
  };
}

/**
 * Rounds a number to the specified decimal places for readable reporting.
 *
 * @param {number|null} value - Number to round.
 * @param {number} decimals - Decimal precision.
 * @returns {number|null} Rounded number or null.
 */
function roundTo(value, decimals = 4) {
  if (value === null || !Number.isFinite(value)) {
    return null;
  }
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Classifies process capability according to standard SPC Cpk thresholds.
 *
 * @param {number|null} cpk - Calculated Cpk value.
 * @param {number} outOfSpecCount - Number of measurements outside [LSL, USL].
 * @param {boolean} zeroVariation - True if sample standard deviation is 0.
 * @returns {{ capabilityStatus: string, severity: string, ncrRecommended: boolean }}
 */
function classifyCapability(cpk, outOfSpecCount, zeroVariation) {
  if (outOfSpecCount > 0) {
    return {
      capabilityStatus: 'OUT_OF_SPEC',
      severity: 'CRITICAL',
      ncrRecommended: true,
    };
  }

  if (zeroVariation) {
    return {
      capabilityStatus: 'CAPABLE_ZERO_VARIATION',
      severity: 'OK',
      ncrRecommended: false,
    };
  }

  if (cpk === null) {
    return {
      capabilityStatus: 'UNKNOWN',
      severity: 'WARNING',
      ncrRecommended: false,
    };
  }

  if (cpk >= 1.67) {
    return {
      capabilityStatus: 'EXCELLENT',
      severity: 'OK',
      ncrRecommended: false,
    };
  }

  if (cpk >= 1.33) {
    return {
      capabilityStatus: 'CAPABLE',
      severity: 'OK',
      ncrRecommended: false,
    };
  }

  if (cpk >= 1.0) {
    return {
      capabilityStatus: 'MARGINAL',
      severity: 'WARNING',
      ncrRecommended: true,
    };
  }

  return {
    capabilityStatus: 'NOT_CAPABLE',
    severity: 'CRITICAL',
    ncrRecommended: true,
  };
}

/**
 * Calculates SPC process capability indices (Cp, Cpk, Cpu, Cpl) and summary
 * statistics from an array of measurements and specification limits.
 *
 * Uses sample standard deviation (Bessel's correction, n - 1). Supports both
 * two-sided specifications (USL and LSL) and one-sided specifications (USL or LSL).
 *
 * @param {object} params
 * @param {number[]} params.measurements - Numeric measurement samples (length >= 2).
 * @param {number|null|undefined} [params.usl] - Upper Specification Limit.
 * @param {number|null|undefined} [params.lsl] - Lower Specification Limit.
 * @returns {object} Detailed SPC statistics and NCR recommendation.
 */
export function calculateCpCpk({ measurements, usl = null, lsl = null }) {
  if (!Array.isArray(measurements)) {
    throw new Error('measurements must be an array of finite numbers.');
  }

  const samples = measurements.map(Number).filter((value) => Number.isFinite(value));
  if (samples.length < 2) {
    throw new Error('At least 2 numeric measurements are required to compute Cp/Cpk.');
  }

  const hasUsl = usl !== null && usl !== undefined && usl !== '';
  const hasLsl = lsl !== null && lsl !== undefined && lsl !== '';
  const numericUsl = hasUsl ? Number(usl) : null;
  const numericLsl = hasLsl ? Number(lsl) : null;

  if (hasUsl && !Number.isFinite(numericUsl)) {
    throw new Error('USL must be a valid finite number.');
  }
  if (hasLsl && !Number.isFinite(numericLsl)) {
    throw new Error('LSL must be a valid finite number.');
  }
  if (numericUsl === null && numericLsl === null) {
    throw new Error('At least one specification limit (USL or LSL) is required.');
  }
  if (numericUsl !== null && numericLsl !== null && numericUsl <= numericLsl) {
    throw new Error(`USL (${numericUsl}) must be greater than LSL (${numericLsl}).`);
  }

  const count = samples.length;
  const sum = samples.reduce((acc, value) => acc + value, 0);
  const mean = sum / count;

  const squaredDiffSum = samples.reduce((acc, value) => acc + (value - mean) ** 2, 0);
  const stdDev = Math.sqrt(squaredDiffSum / (count - 1));

  const min = Math.min(...samples);
  const max = Math.max(...samples);

  const outOfSpecValues = samples.filter(
    (value) =>
      (numericUsl !== null && value > numericUsl) ||
      (numericLsl !== null && value < numericLsl)
  );

  const zeroVariation = stdDev === 0;
  let cp = null;
  let cpu = null;
  let cpl = null;
  let cpk = null;

  if (!zeroVariation) {
    if (numericUsl !== null && numericLsl !== null) {
      cp = (numericUsl - numericLsl) / (6 * stdDev);
    }
    if (numericUsl !== null) {
      cpu = (numericUsl - mean) / (3 * stdDev);
    }
    if (numericLsl !== null) {
      cpl = (mean - numericLsl) / (3 * stdDev);
    }

    if (cpu !== null && cpl !== null) {
      cpk = Math.min(cpu, cpl);
    } else {
      cpk = cpu !== null ? cpu : cpl;
    }
  }

  const classification = classifyCapability(cpk, outOfSpecValues.length, zeroVariation);

  return {
    count,
    usl: numericUsl,
    lsl: numericLsl,
    mean: roundTo(mean, 4),
    stdDev: roundTo(stdDev, 6),
    min: roundTo(min, 4),
    max: roundTo(max, 4),
    cp: roundTo(cp, 3),
    cpu: roundTo(cpu, 3),
    cpl: roundTo(cpl, 3),
    cpk: roundTo(cpk, 3),
    zeroVariation,
    outOfSpecCount: outOfSpecValues.length,
    outOfSpecValues,
    ...classification,
  };
}
