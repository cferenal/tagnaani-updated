# Tagna-Ani v3 admin terminal and request log

Install this update alone. It includes the v2 log and phone confirmation support. It targets the December 3 admin operations source, commit 0835f19. This ZIP is a patch, so keep all existing app files and review any intervening edits.

1. Merge server and src into the existing app directory alongside package.json, normally tagnaAni. Use Node 24, npm ci, npm test and npm run build.
2. Check that TAGNA_ADMIN_USERNAME is precesion (case insensitive) and RENDER_DEPLOY_HOOK_URL is still configured. Keep the existing Neon DATABASE_URL. Never paste secrets into the command console.
3. Deploy the merged code once via the linked branch. For SMS send confirmation, follow REQUEST-LOG.md. The terminal runs without the optional SMS callback or Render API key.
4. Open /admin as precesion. Open Terminal, enter your existing account password and run version then diagnose. Test another administrator in a separate browser profile. Request log, Action log, SMS history, health checks, weather and messaging remain available. Terminal and the deploy form must be absent.
5. To roll back, revert the app commit. Do not change the database connection.

## Commands

- diagnose or health --all runs the built-in checks, including live weather requests for Iligan, scheduler timing, failed replies, queue delays, SMS credentials being configured and database queries. It makes no SMS or deploy request. Review CHECK NEXT first. A missing callback means phone sending cannot be confirmed. If the app or database is offline, use the provider dashboards because login also requires a working database.
- help, status, version, uptime, whoami, history, clear. Use Tab for suggestions and the arrow keys to recall inputs. Clear removes the screen output. History retains 100 recent command names, excluding phone searches and simulation arguments. Lock after use. The terminal locks after five minutes without a command.
- render status, render metrics, render logs 50 and render errors show this process only. The 100-entry in-memory log contains category, HTTP status and time. Restart clears it. For full platform logs use Render. render env shows configured names without values. render deployments needs an optional read-only RENDER_API_KEY and RENDER_SERVICE_ID. render deploy requires REDEPLOY confirmation and retains the five-minute cooldown.
- db status, db ping, db tables, db size, db sessions, db users, db subscribers and db integrity. Size is for the current PostgreSQL database. Integrity checks core collections and active session references. db export downloads a JSON summary of roles, cities, crops and subscriber count. Keep your PostgreSQL backup for restores.
- sms status, sms daily, sms scheduler, sms queue, sms failed, sms pending, sms logs 20, sms latency and sms search 09123456789. Full requester numbers are visible to admins. Use sms retry followed by the 10-character attempt ID from sms failed. Type RETRY to confirm. This can cost SMS credit. Only retained failed advisory, help or location replies with fewer than three attempts and an unsent reply within 24 hours qualify. Unknown outcomes, codes, expired replies and already accepted messages cannot be retried here.
- weather 9200, weather compare 9200 8000, location 9200, nasa status, met status, openmeteo status and simulate ANI 9200 Rice Drought. Simulation previews an advisory without dispatching an SMS.

The terminal accepts a fixed command list. It does not run arbitrary shell or SQL statements. The deploy button uses its own confirmation even when the console is locked. External service checks and repeated searches consume provider resources. No background polling is added.
