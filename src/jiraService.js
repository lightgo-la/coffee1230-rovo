import api, { route } from '@forge/api';
import { extractTextFromAdf } from './spc.js';

/**
 * Converts a plain-text string into a valid Jira REST API v3
 * Atlassian Document Format (ADF) document object.
 *
 * @param {string} text - Plain text content (newlines become paragraphs).
 * @returns {object} ADF document structure.
 */
export function textToAdf(text) {
  const normalized = typeof text === 'string' && text.trim().length > 0 ? text : 'No details provided.';
  const lines = normalized.split(/\r?\n/);

  const content = lines
    .filter((line, index) => line.length > 0 || (index > 0 && lines[index - 1].length > 0))
    .map((line) => ({
      type: 'paragraph',
      content: line.length > 0 ? [{ type: 'text', text: line }] : [],
    }));

  return {
    type: 'doc',
    version: 1,
    content: content.length > 0 ? content : [{ type: 'paragraph', content: [{ type: 'text', text: normalized }] }],
  };
}

const JIRA_ISSUE_KEY_PATTERN = /^[A-Z][A-Z0-9_]*-\d+$/i;
const JIRA_PROJECT_KEY_PATTERN = /^[A-Z][A-Z0-9_]*$/i;

/**
 * Validates and normalizes a Jira issue key (for example "KAN-12").
 * Rejects non-ASCII placeholders (such as "이슈키") before making an HTTP request.
 *
 * @param {string} issueKey - Candidate Jira issue key.
 * @returns {string} Trimmed uppercase issue key.
 */
export function normalizeJiraIssueKey(issueKey) {
  if (typeof issueKey !== 'string' || !JIRA_ISSUE_KEY_PATTERN.test(issueKey.trim())) {
    throw new Error(
      `Invalid Jira issue key "${issueKey ?? ''}". Expected format like PROJ-12.`
    );
  }
  return issueKey.trim().toUpperCase();
}

/**
 * Validates and normalizes a Jira project key (for example "KAN").
 *
 * @param {string} projectKey - Candidate Jira project key.
 * @returns {string} Trimmed uppercase project key.
 */
export function normalizeJiraProjectKey(projectKey) {
  if (typeof projectKey !== 'string' || !JIRA_PROJECT_KEY_PATTERN.test(projectKey.trim())) {
    throw new Error(
      `Invalid Jira project key "${projectKey ?? ''}". Expected uppercase letters/numbers like PROJ.`
    );
  }
  return projectKey.trim().toUpperCase();
}

/**
 * Infers the Jira project key from an issue key (for example "KAN-12" -> "KAN").
 *
 * @param {string|undefined|null} issueKey - Jira issue key.
 * @returns {string|null} Uppercase project key or null if not matched.
 */
export function extractProjectKeyFromIssueKey(issueKey) {
  if (typeof issueKey !== 'string') {
    return null;
  }
  const match = issueKey.trim().match(/^([A-Z][A-Z0-9_]*)-(\d+)$/i);
  return match ? match[1].toUpperCase() : null;
}

/**
 * Safely parses a Forge response body as JSON, falling back to plain text on error.
 *
 * @param {Response} response - Fetch-like response from requestJira.
 * @returns {Promise<any>} Parsed JSON or raw text.
 */
async function readResponsePayload(response) {
  const text = await response.text();
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/**
 * Creates a Jira client bound to Forge's `.asUser()` context so every Jira API
 * request enforces the calling user's Jira permissions.
 *
 * @param {object} [forgeApi] - Optional Forge API override for dependency injection in tests.
 * @returns {{ requestJira: Function }} Jira request client.
 */
export function createUserJiraClient(forgeApi = api) {
  return {
    requestJira: (pathRoute, options) => forgeApi.asUser().requestJira(pathRoute, options),
  };
}

/**
 * Fetches a Jira issue's summary, description, comments, and project metadata.
 *
 * @param {string} issueKey - Jira issue key (for example "KAN-1").
 * @param {{ requestJira: Function }} [jiraClient] - Jira client.
 * @returns {Promise<{ issueKey: string, projectKey: string|null, summary: string, combinedText: string }>}
 */
export async function fetchJiraIssueText(issueKey, jiraClient = createUserJiraClient()) {
  const trimmedKey = normalizeJiraIssueKey(issueKey);
  const response = await jiraClient.requestJira(
    route`/rest/api/3/issue/${trimmedKey}?fields=summary,description,comment,project,issuetype,status`,
    {
      method: 'GET',
      headers: { Accept: 'application/json' },
    }
  );

  const payload = await readResponsePayload(response);
  if (!response.ok) {
    const details = typeof payload === 'string' ? payload : JSON.stringify(payload);
    throw new Error(`Failed to fetch Jira issue ${trimmedKey} (${response.status}): ${details}`);
  }

  const summary = payload?.fields?.summary || '';
  const descriptionText = extractTextFromAdf(payload?.fields?.description);
  const commentsText = Array.isArray(payload?.fields?.comment?.comments)
    ? payload.fields.comment.comments.map((comment) => extractTextFromAdf(comment.body)).join('\n')
    : '';

  const combinedText = [summary, descriptionText, commentsText].filter(Boolean).join('\n');

  return {
    issueKey: payload?.key || trimmedKey,
    projectKey: payload?.fields?.project?.key || extractProjectKeyFromIssueKey(trimmedKey),
    summary,
    descriptionText,
    commentsText,
    combinedText,
  };
}

/**
 * Resolves a valid non-subtask issue type name for the target Jira project.
 *
 * Preference order:
 *   1. Explicitly requested issueType (case-insensitive match)
 *   2. "NCR" (if configured in the project)
 *   3. "Bug"
 *   4. "Task"
 *   5. First available non-subtask issue type
 *
 * @param {string} projectKey - Jira project key.
 * @param {string|undefined} preferredIssueType - Requested issue type name.
 * @param {{ requestJira: Function }} jiraClient - Jira client.
 * @returns {Promise<string>} Resolved Jira issue type name.
 */
export async function resolveIssueTypeName(projectKey, preferredIssueType, jiraClient) {
  const response = await jiraClient.requestJira(
    route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`,
    {
      method: 'GET',
      headers: { Accept: 'application/json' },
    }
  );

  if (!response.ok) {
    return preferredIssueType || 'Task';
  }

  const payload = await readResponsePayload(response);
  const issueTypes = Array.isArray(payload?.issueTypes)
    ? payload.issueTypes
    : Array.isArray(payload?.values)
      ? payload.values
      : [];

  const standardTypes = issueTypes.filter((item) => item && !item.subtask && item.name);
  if (standardTypes.length === 0) {
    return preferredIssueType || 'Task';
  }

  const candidates = [preferredIssueType, 'NCR', 'Bug', 'Task'].filter(Boolean);
  for (const candidate of candidates) {
    const matched = standardTypes.find(
      (item) => item.name.toLowerCase() === candidate.toLowerCase()
    );
    if (matched) {
      return matched.name;
    }
  }

  return standardTypes[0].name;
}

/**
 * Creates a Non-Conformance Report (NCR) issue in Jira.
 *
 * @param {object} params
 * @param {string} [params.projectKey] - Target project key (inferred from sourceIssueKey if omitted).
 * @param {string} [params.sourceIssueKey] - Related Jira issue key where measurements originated.
 * @param {string} params.summary - Concise NCR summary.
 * @param {string} params.description - Detailed NCR description.
 * @param {string} [params.issueType] - Preferred Jira issue type name.
 * @param {string} [params.priority] - Optional Jira priority name (e.g. "High").
 * @param {{ requestJira: Function }} [jiraClient] - Jira client.
 * @returns {Promise<{ id: string, key: string, self: string, projectKey: string, issueType: string }>}
 */
export async function createNcrIssue(
  { projectKey, sourceIssueKey, summary, description, issueType, priority },
  jiraClient = createUserJiraClient()
) {
  if (!summary || typeof summary !== 'string' || !summary.trim()) {
    throw new Error('NCR summary is required.');
  }
  if (!description || typeof description !== 'string' || !description.trim()) {
    throw new Error('NCR description is required.');
  }

  const normalizedSourceKey = sourceIssueKey ? normalizeJiraIssueKey(sourceIssueKey) : null;
  const rawProjectKey = projectKey || extractProjectKeyFromIssueKey(normalizedSourceKey);
  if (!rawProjectKey) {
    throw new Error('projectKey is required (or provide sourceIssueKey such as PROJ-1).');
  }
  const resolvedProjectKey = normalizeJiraProjectKey(rawProjectKey);

  const resolvedIssueType = await resolveIssueTypeName(resolvedProjectKey, issueType, jiraClient);
  const fullDescription = normalizedSourceKey
    ? `Source Jira Issue: ${normalizedSourceKey}\n\n${description.trim()}`
    : description.trim();

  const buildBody = (includePriority) => {
    const fields = {
      project: { key: resolvedProjectKey },
      summary: summary.trim(),
      description: textToAdf(fullDescription),
      issuetype: { name: resolvedIssueType },
    };

    if (includePriority && priority && typeof priority === 'string' && priority.trim()) {
      fields.priority = { name: priority.trim() };
    }

    return JSON.stringify({ fields });
  };

  let response = await jiraClient.requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: buildBody(true),
  });

  // Some Jira project screens omit the priority field; retry once without priority if rejected.
  if (!response.ok && priority) {
    const firstError = await readResponsePayload(response);
    const priorityRejected =
      response.status === 400 &&
      JSON.stringify(firstError).toLowerCase().includes('priority');

    if (priorityRejected) {
      response = await jiraClient.requestJira(route`/rest/api/3/issue`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: buildBody(false),
      });
    } else {
      throw new Error(
        `Failed to create NCR issue in ${resolvedProjectKey} (${response.status}): ${JSON.stringify(firstError)}`
      );
    }
  }

  const result = await readResponsePayload(response);
  if (!response.ok) {
    const details = typeof result === 'string' ? result : JSON.stringify(result);
    throw new Error(`Failed to create NCR issue in ${resolvedProjectKey} (${response.status}): ${details}`);
  }

  // Best-effort comment back on the source Jira issue so the NCR link is visible in audit history.
  let sourceCommentAdded = false;
  if (normalizedSourceKey) {
    try {
      const commentResponse = await jiraClient.requestJira(
        route`/rest/api/3/issue/${normalizedSourceKey}/comment`,
        {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            body: textToAdf(
              `NCR issue ${result.key} (${resolvedIssueType}) was created from this issue's SPC analysis.`
            ),
          }),
        }
      );
      sourceCommentAdded = commentResponse.ok;
    } catch {
      sourceCommentAdded = false;
    }
  }

  return {
    id: result.id,
    key: result.key,
    self: result.self,
    projectKey: resolvedProjectKey,
    issueType: resolvedIssueType,
    sourceCommentAdded,
  };
}
