import { calculateCpCpk, parseNumberList, parseSpecFromText } from './spc.js';
import { createNcrIssue, createUserJiraClient, fetchJiraIssueText } from './jiraService.js';

/**
 * Builds a concise suggested NCR summary and description when a process fails
 * capability requirements, so the Rovo agent can file an NCR cleanly.
 *
 * @param {string|null} issueKey - Source Jira issue key if present.
 * @param {object} metrics - Result object returned by calculateCpCpk.
 * @returns {{ summary: string, description: string }}
 */
function buildSuggestedNcrPayload(issueKey, metrics) {
  const sourceLabel = issueKey || 'Direct Measurement Input';
  const summary = `[NCR] Process Capability Failure (${sourceLabel}, Cpk=${metrics.cpk ?? 'N/A'})`;
  const lines = [
    `Process capability check triggered an NCR recommendation for ${sourceLabel}.`,
    `Status: ${metrics.capabilityStatus} (${metrics.severity})`,
    `Sample Count (n): ${metrics.count}`,
    `USL: ${metrics.usl ?? 'N/A'} | LSL: ${metrics.lsl ?? 'N/A'}`,
    `Mean: ${metrics.mean} | StdDev (s): ${metrics.stdDev}`,
    `Cp: ${metrics.cp ?? 'N/A'} | Cpk: ${metrics.cpk ?? 'N/A'} (Cpu: ${metrics.cpu ?? 'N/A'}, Cpl: ${metrics.cpl ?? 'N/A'})`,
    `Out-of-Spec Count: ${metrics.outOfSpecCount}${
      metrics.outOfSpecValues.length > 0 ? ` (${metrics.outOfSpecValues.join(', ')})` : ''
    }`,
    '',
    'Recommended Action: Investigate root cause of process variation/centering shift and verify containment.',
  ];

  return {
    summary,
    description: lines.join('\n'),
  };
}

/**
 * Rovo action handler: calculates Cp and Cpk from a Jira issue's measurements
 * and/or direct action inputs.
 *
 * @param {object} payload - Rovo action inputs and optional Jira context.
 * @param {object} [_context] - Forge invocation context.
 * @param {{ requestJira: Function }} [jiraClient] - Optional Jira client override for testing.
 * @returns {Promise<object>} Structured capability analysis result or error summary.
 */
export async function calculateCpCpkAction(payload = {}, _context = {}, jiraClient) {
  const issueKey = payload.issueKey || payload?.context?.jira?.issueKey || null;
  let parsed = { usl: null, lsl: null, target: null, measurements: [] };
  let issueSummary = null;
  let projectKey = null;

  try {
    if (issueKey) {
      const client = jiraClient || createUserJiraClient();
      const issue = await fetchJiraIssueText(issueKey, client);
      issueSummary = issue.summary;
      projectKey = issue.projectKey;

      const bodyText = [issue.descriptionText, issue.commentsText].filter(Boolean).join('\n');
      parsed = parseSpecFromText(bodyText);

      // Fall back to summary only for missing spec limits, avoiding false measurement matches on titles like "Line 1".
      if (parsed.usl === null || parsed.lsl === null) {
        const summarySpec = parseSpecFromText(issue.summary);
        if (parsed.usl === null) parsed.usl = summarySpec.usl;
        if (parsed.lsl === null) parsed.lsl = summarySpec.lsl;
      }
    }

    const usl =
      payload.usl !== undefined && payload.usl !== null && payload.usl !== ''
        ? Number(payload.usl)
        : parsed.usl;

    const lsl =
      payload.lsl !== undefined && payload.lsl !== null && payload.lsl !== ''
        ? Number(payload.lsl)
        : parsed.lsl;

    const directMeasurements = parseNumberList(payload.measurements);
    const measurements = directMeasurements.length > 0 ? directMeasurements : parsed.measurements;

    if (measurements.length === 0) {
      return {
        ok: false,
        issueKey,
        error:
          'No measurement values were found. Provide comma-separated measurements or add them to the Jira issue description (e.g., "USL: 10.5", "LSL: 9.5", "Measurements: 10.1, 10.2, 9.9").',
      };
    }

    const metrics = calculateCpCpk({ measurements, usl, lsl });
    const result = {
      ok: true,
      issueKey,
      projectKey,
      issueSummary,
      target: parsed.target,
      ...metrics,
    };

    if (metrics.ncrRecommended) {
      result.suggestedNcr = buildSuggestedNcrPayload(issueKey, metrics);
    }

    console.log(
      `Calculated SPC metrics for ${issueKey || 'direct-input'}: Cp=${metrics.cp}, Cpk=${metrics.cpk}, status=${metrics.capabilityStatus}`
    );

    return result;
  } catch (error) {
    console.error('calculateCpCpkAction failed:', error);
    return {
      ok: false,
      issueKey,
      error: error.message || 'Failed to calculate Cp/Cpk.',
    };
  }
}

/**
 * Rovo action handler: creates a Jira NCR (Non-Conformance Report) issue.
 *
 * @param {object} payload - Rovo action inputs and optional Jira context.
 * @param {object} [_context] - Forge invocation context.
 * @param {{ requestJira: Function }} [jiraClient] - Optional Jira client override for testing.
 * @returns {Promise<object>} Created NCR issue details or error summary.
 */
export async function createNcrIssueAction(payload = {}, _context = {}, jiraClient) {
  const sourceIssueKey = payload.sourceIssueKey || payload?.context?.jira?.issueKey || null;
  const projectKey = payload.projectKey || payload?.context?.jira?.projectKey || null;

  try {
    const client = jiraClient || createUserJiraClient();
    const created = await createNcrIssue(
      {
        projectKey,
        sourceIssueKey,
        summary: payload.summary,
        description: payload.description,
        issueType: payload.issueType,
        priority: payload.priority,
      },
      client
    );

    console.log(`Created NCR issue ${created.key} in project ${created.projectKey}`);

    return {
      ok: true,
      ...created,
      sourceIssueKey,
      message: `Created NCR issue ${created.key} (${created.issueType}) in project ${created.projectKey}.`,
    };
  } catch (error) {
    console.error('createNcrIssueAction failed:', error);
    return {
      ok: false,
      projectKey,
      sourceIssueKey,
      error: error.message || 'Failed to create NCR issue.',
    };
  }
}
