import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateCpCpkAction, createNcrIssueAction } from '../src/index.js';

function createMockResponse(status, body) {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return raw;
    },
  };
}

function routeToString(pathRoute) {
  return pathRoute?.value_ ?? String(pathRoute);
}

test('calculateCpCpkAction fetches Jira issue ADF and computes Cp/Cpk + suggested NCR', async () => {
  const calls = [];
  const mockClient = {
    async requestJira(pathRoute, options) {
      calls.push({ pathRoute: routeToString(pathRoute), options });
      return createMockResponse(200, {
        key: 'KAN-7',
        fields: {
          summary: 'Line A Diameter Check',
          project: { key: 'KAN' },
          description: {
            type: 'doc',
            version: 1,
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'USL: 10.5' }] },
              { type: 'paragraph', content: [{ type: 'text', text: 'LSL: 9.5' }] },
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Measurements: 10.45, 10.48, 10.52, 10.46, 10.49' }],
              },
            ],
          },
          comment: { comments: [] },
        },
      });
    },
  };

  const result = await calculateCpCpkAction({ issueKey: 'KAN-7' }, {}, mockClient);

  assert.equal(calls.length, 1);
  assert.ok(calls[0].pathRoute.startsWith('/rest/api/3/issue/KAN-7'));
  assert.equal(result.ok, true);
  assert.equal(result.issueKey, 'KAN-7');
  assert.equal(result.projectKey, 'KAN');
  assert.equal(result.count, 5);
  assert.equal(result.outOfSpecCount, 1);
  assert.equal(result.ncrRecommended, true);
  assert.ok(result.suggestedNcr.summary.includes('KAN-7'));
});

test('createNcrIssueAction resolves issue type and creates Jira NCR issue', async () => {
  const calls = [];
  const mockClient = {
    async requestJira(pathRoute, options) {
      const routePath = routeToString(pathRoute);
      calls.push({ pathRoute: routePath, method: options?.method, body: options?.body });

      if (routePath.includes('createmeta')) {
        return createMockResponse(200, {
          issueTypes: [
            { name: 'Sub-task', subtask: true },
            { name: 'Task', subtask: false },
            { name: 'Bug', subtask: false },
          ],
        });
      }

      return createMockResponse(201, {
        id: '10042',
        key: 'KAN-18',
        self: 'https://one-atlas-ojvv.atlassian.net/rest/api/3/issue/10042',
      });
    },
  };

  const result = await createNcrIssueAction(
    {
      sourceIssueKey: 'KAN-7',
      summary: '[NCR] Diameter out of spec on Line A',
      description: 'Cpk=0.45, USL=10.5, LSL=9.5, 1 sample exceeded USL.',
      priority: 'High',
    },
    {},
    mockClient
  );

  assert.equal(result.ok, true);
  assert.equal(result.key, 'KAN-18');
  assert.equal(result.projectKey, 'KAN');
  assert.equal(result.issueType, 'Bug');
  assert.equal(result.sourceCommentAdded, true);
  assert.equal(calls.length, 3);

  const postedPayload = JSON.parse(calls[1].body);
  assert.equal(postedPayload.fields.project.key, 'KAN');
  assert.equal(postedPayload.fields.issuetype.name, 'Bug');
  assert.equal(postedPayload.fields.priority.name, 'High');
  assert.ok(postedPayload.fields.description.content[0].content[0].text.includes('KAN-7'));
});

test('createNcrIssueAction retries cleanly when priority field is not on project screen', async () => {
  let postCount = 0;
  const mockClient = {
    async requestJira(pathRoute) {
      if (routeToString(pathRoute).includes('createmeta')) {
        return createMockResponse(200, {
          issueTypes: [{ name: 'NCR', subtask: false }],
        });
      }

      postCount += 1;
      if (postCount === 1) {
        return createMockResponse(400, {
          errors: { priority: "Field 'priority' cannot be set. It is not on the appropriate screen." },
        });
      }

      return createMockResponse(201, { id: '10043', key: 'KAN-19', self: 'https://example.test/10043' });
    },
  };

  const result = await createNcrIssueAction(
    {
      projectKey: 'KAN',
      summary: '[NCR] Test screen fallback',
      description: 'Cpk=0.80',
      priority: 'High',
    },
    {},
    mockClient
  );

  assert.equal(result.ok, true);
  assert.equal(result.key, 'KAN-19');
  assert.equal(result.issueType, 'NCR');
  assert.equal(postCount, 2);
});

test('calculateCpCpkAction rejects non-ASCII placeholder issueKey before calling Jira API', async () => {
  let apiCalled = false;
  const mockClient = {
    async requestJira() {
      apiCalled = true;
      return createMockResponse(200, {});
    },
  };

  const result = await calculateCpCpkAction({ issueKey: '이슈키' }, {}, mockClient);

  assert.equal(apiCalled, false);
  assert.equal(result.ok, false);
  assert.match(result.error, /Invalid Jira issue key/);
});

test('calculateCpCpkAction ignores numbers in Jira summary when reading unlabeled measurements from description', async () => {
  const mockClient = {
    async requestJira() {
      return createMockResponse(200, {
        key: 'KAN-9',
        fields: {
          summary: 'Line 1 Inspection Batch 99',
          project: { key: 'KAN' },
          description: {
            type: 'doc',
            version: 1,
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'USL: 10.5' }] },
              { type: 'paragraph', content: [{ type: 'text', text: 'LSL: 9.5' }] },
              { type: 'paragraph', content: [{ type: 'text', text: '10.0, 10.1, 9.9, 10.0' }] },
            ],
          },
          comment: { comments: [] },
        },
      });
    },
  };

  const result = await calculateCpCpkAction({ issueKey: 'KAN-9' }, {}, mockClient);

  assert.equal(result.ok, true);
  assert.equal(result.count, 4);
  assert.equal(result.min, 9.9);
  assert.equal(result.max, 10.1);
});
