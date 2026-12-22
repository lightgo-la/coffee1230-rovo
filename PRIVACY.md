# Privacy Policy — Coffee1230 Rovo SPC & NCR Agent

**Effective Date:** December 22, 2026  
**Contact:** `lightgo1230@gmail.com`  
**Repository:** https://github.com/lightgo-la/coffee1230-rovo

## 1. Overview
Coffee1230 Rovo SPC & NCR Agent (`coffee1230-rovo`) is an Atlassian Forge app for Jira and Rovo that calculates Statistical Process Control (SPC) capability indices (`Cp`, `Cpk`, `Cpu`, `Cpl`) from Jira issue measurements and creates linked Non-Conformance Report (NCR) issues when requested.

## 2. Data Accessed
The app runs inside the Atlassian Forge platform (`Runs on Atlassian` eligible) and only requests least-privilege Jira permissions:
- `read:jira-work`: Reads Jira issue summaries, descriptions, comments, and project issue type metadata via `api.asUser().requestJira(...)` when invoked by the user.
- `write:jira-work`: Creates an NCR issue in Jira and posts a traceability comment on the source Jira issue when initiated by the user.

## 3. Data Storage and Sharing
- **No external data transmission:** The app declares no external egress permissions or remote backends and does not send Jira or user data to third-party servers.
- **No personal data storage:** The app does not store user personal data or Jira issue contents in Forge storage or external databases. All calculations are performed transiently in memory during the action invocation.
- **User-scoped access control:** All Jira REST API calls execute under the invoking user's permissions (`api.asUser()`).

## 4. Data Retention and Deletion
Because the app does not persist data outside Jira, removing the app from your Jira site immediately ceases all access. Issues or comments created in Jira remain under your Jira site's standard retention and administration controls.

## 5. Contact
For privacy questions or support, contact `lightgo1230@gmail.com`.
