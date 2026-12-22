# Coffee1230 Rovo SPC & NCR Agent

An Atlassian Forge Rovo Agent that reads process measurement values and specification limits directly from Jira issues, calculates Statistical Process Control (SPC) capability indices (`Cp`, `Cpk`, `Cpu`, `Cpl`), and creates linked Non-Conformance Report (NCR) issues in Jira when capability requirements are not met.

## ▶️ **Watch the Demo Video:** https://youtu.be/Oa-QkP18-v4

## Features
- **Jira Issue SPC Analysis (`calculate-cp-cpk`)**
  - Fetches Jira issue summaries, descriptions (Atlassian Document Format), and comments via Jira REST API v3 using user-scoped authorization (`api.asUser().requestJira`).
  - Parses specification limits (`USL`, `LSL`, `Target`) and measurement arrays from Jira issue text or direct chat inputs.
  - Calculates sample mean, sample standard deviation ($n - 1$), `Cp`, `Cpk`, `Cpu`, `Cpl`, min/max, and out-of-spec counts.
  - Classifies process capability (`EXCELLENT`, `CAPABLE`, `MARGINAL`, `NOT_CAPABLE`, `OUT_OF_SPEC`, `CAPABLE_ZERO_VARIATION`) and flags when an NCR is recommended (`Cpk < 1.33` or any out-of-spec measurement).
- **Automated NCR Creation (`create-ncr-issue`)**
  - Resolves a valid non-subtask issue type in the target Jira project (`NCR` -> `Bug` -> `Task` -> first available standard issue type).
  - Formats the NCR body as valid Jira ADF including statistical metrics and source issue reference.
  - Handles Jira screen field variations gracefully (retries without `priority` if the field is not on the project's create screen).
  - Adds a best-effort traceability comment on the source Jira issue referencing the newly created NCR key.

## Project Structure
- `manifest.yml` — Forge `rovo:agent`, `action`, `function` definitions (`nodejs26.x`) and least-privilege scopes (`read:jira-work`, `write:jira-work`).
- `src/spc.js` — Pure JavaScript ADF text extractor, specification/measurement parser, and `calculateCpCpk` engine.
- `src/jiraService.js` — Jira REST API v3 client wrapper, strict issue/project key validation, issue type resolver, and NCR issue creator.
- `src/index.js` — Rovo action handlers (`calculateCpCpkAction`, `createNcrIssueAction`).
- `test/spc.test.js` & `test/actions.test.js` — Native Node.js unit test suite (`node --test`).

## Local Validation
```bash
npm install
npm test
forge lint
```

## Deploy & Install
```bash
forge deploy -e development --non-interactive
forge install --site <your-site>.atlassian.net --product jira -e development --non-interactive

# Production deployment (required for app Sharing / distribution)
forge deploy -e production --non-interactive
```

## Example Jira Issue Format
```text
USL: 203.0
LSL: 197.0
Target: 200.0
Measurements: 202.3, 202.7, 202.9, 203.2, 202.6, 202.8, 203.3, 202.5, 202.7, 202.8
```

## Example Rovo Prompts
- `Calculate Cp and Cpk for CLSD-6`
- `Calculate Cp and Cpk for CLSD-7, and create an NCR issue if it fails capability requirements`
