# Tagna-Ani Admin v4

This cumulative patch includes the v2 request log and v3 terminal. It was built against the saved app source plus the December 3 admin operations and v3 updates. The ZIP contains only changed files. The live repository has not been compared. Review any intervening edits, especially in src/api/base44Client.js.

## Install

1. On a branch, merge the server and src folders into the existing app directory that contains package.json. Keep unrelated files. Use Node 24 and run npm ci, npm test and npm run build.
2. Keep DATABASE_URL, TAGNA_ADMIN_USERNAME (precesion), the existing deployment hook and SMS credentials. No database migration or new package is needed. For live deployment details configure a read-only RENDER_API_KEY with permission to view this service's deployments. The app also needs RENDER_SERVICE_ID. Keep keys on Render only.
3. Deploy the merged code. Existing sessions require a fresh sign-in. Open Admin, Terminal and unlock with your current owner password. Run version and diagnose. Confirm the new password works before closing your password manager. Do not revert to v3 after a password change without checking TAGNA_ADMIN_PASSWORD because v3 can overwrite the database password on startup.
4. Each active browser sends a session renewal on interaction, at most once per minute. After 24 hours without renewal, sign in again. Background jobs and status checks do not renew your session. The terminal also locks after five minutes without a command.

## Daily reminders

Run sms daily to check today's batch. At or after 6:15 AM Philippine time, sms send overdue immediately starts or resumes today's pending reminders for opted-in recipients. This uses your phone's SMS credit. There is no second confirmation. It ignores previous days, broadcasts, completed recipients and uncertain previous attempts. It does not resend a finished batch, impersonate a scheduled run or repair the scheduler. If Render restarts during the run, check sms daily and run sms send overdue again for remaining pending entries. Check individual outcomes in Request log. Phone confirmation setup is in REQUEST-LOG.md.

If the last authenticated scheduler call predates 6 AM, check the external job logs for that day and schedule at least one run after 6 AM PHT. Confirm the request uses the correct daily endpoint and matching SMS_DAILY_SECRET. An HTTP success before 6 AM does not create that day's batch.

## Terminal commands

- passwd opens the owner's password form. Use your current owner password and a different password with 12 to 128 characters. A successful change signs out all owner sessions. Neon then controls the owner password across restarts. TAGNA_ADMIN_PASSWORD remains a bootstrap value for a new database. Store the new password securely. Never enter passwords on the command line.
- passwd USERNAME sets a temporary password for another administrator or user. Share it privately. Existing sessions end and the recipient must replace it at sign-in. Password values are excluded from command history and audit entries.
- user list lists account names and roles. user edit USERNAME opens a farmer form. Fill only the fields to change. A new mobile number requires verification and disables reminders to the old number. Use the Farmers tab for ambiguous ZIP codes. Refresh the Farmers tab after saving.
- render deploy requires REDEPLOY. render deploy status shows the last admin request and the running commit. With API access, the terminal checks every 12 seconds for up to two minutes after a terminal deployment. It tracks the requested ID if Render returns one. For queued requests without an ID it labels the latest service deployment separately. Use render deployments for history. The displayed running version may still be the old one during a build.
- nasa status uses Iligan as a test point. nasa status 8000 checks Davao City. Use a unique four-digit ZIP. Each count is the number of usable monthly climatology values out of 12, from January to December. This does not check current weather. Use weather 8000 for that.
- help lists commands. Use Tab to complete a command and arrow keys for recent input. db export is a summary, not a database backup.

## Verification

The production build and 35 local tests passed. The tests use isolated local databases, mocked SMS dispatch and simulated provider replies. A mobile viewport browser check verified terminal focus, form cancellation and expiration redirect. No live text was sent and no live account or Render configuration was changed.
