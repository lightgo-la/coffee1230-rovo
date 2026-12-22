# Coffee1230 Rovo SPC & NCR Agent

An Atlassian Forge Rovo Agent that reads process measurement values and specification limits directly from Jira issues, calculates Statistical Process Control (SPC) capability indices (`Cp`, `Cpk`, `Cpu`, `Cpl`), and creates linked Non-Conformance Report (NCR) issues in Jira when capability requirements are not met.

## ▶️ Watch the Demo Video: https://youtu.be/Oa-QkP18-v4
[Atlassian Install Jira App_coffee1230-rovo](https://developer.atlassian.com/console/install/9bc54b27-e1ed-4db5-9f6f-69682e571a1b?signature=AYABeLKE0dJn3kLWvIeHULWjY3wAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB337cKxFRax3w2GJflUU3IwAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDE1QzpZzlu%2BZiawB7wIBEIA7RdzUyP5APddVj7tOv72VwWyB7c12diJPPQ6X8AuL6S7qZBeN3wR1AME40SmyD0eVbm%2FlDkDyGk3SalkAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHVNWBuT7EU2eSCKvT6OVPrAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMOCwMSHsHaBs%2BNFhxAgEQgDuk7I88jrIvCFdGSSzyE6KtEPskQ89G04BFmLqMAMwNi5CD2CnkfDTTp5KO8JqfqYVwkD053CzjHn6JkgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAVggQ%2BA9EvU6OO6MdH3sZ8QAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAw9Gb91Ma7j7eirM%2BwCARCAOwj0DN2LYmtbLjBBJuF%2F0hEOUlcmPtDQXcKu8a148TEXtZren%2F2WzKA6GtI%2FWw7YoqvCLhfrVGoNBP3lAgAAAAAMAAAQAAAAAAAAAAAAAAAAANn%2FBL1o%2BrvhJ4TexZiCskL%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIq9FOjMKq%2BQabxiRsDFDc8B0Id6NN2JizTvGzLZZ0%2BFwFajwEfhh0TYr5q7d1ofrySuwT1A61zc4w59yR9kRxeuJY%3D&product=jira)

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
