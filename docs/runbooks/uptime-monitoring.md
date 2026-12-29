# Uptime monitoring

The workflow `.github/workflows/uptime.yml` checks the live API and website every 10
minutes. It does two things:

1. **Alerts.** When the API or website does not answer after a few tries, the run
   fails, and GitHub emails the person who added the workflow to the repo (the
   normal "workflow run failed" email). Check that GitHub → Settings →
   Notifications → Actions is set to email on failed workflows.
2. **Keeps the free API server awake.** Render's free plan puts a server to sleep
   after 15 minutes with no visits, and the next visitor waits 30–60 seconds while it
   wakes. A check every 10 minutes stops that.

## Switching it on

It does nothing until the repo sets two Actions variables (GitHub → the repo →
Settings → Secrets and variables → Actions → **Variables**):

| Variable         | Value                                               |
| ---------------- | --------------------------------------------------- |
| `UPTIME_API_URL` | `https://workproof-s8t7.onrender.com/api/v1/health` |
| `UPTIME_WEB_URL` | `https://workproof-p8gn.vercel.app/`                |

They are set only in the repo that deploys (IT24104300/workproof). Other copies of
the repo skip the job, so it costs them no Actions minutes. To run a check straight
away: Actions → Uptime → **Run workflow**.

## Things to know

- **Free hours.** Render's free plan gives 750 instance hours a month per account. One
  server awake all month uses about 744, so this fits only if it is the only free
  Render service in the account that stays awake.
- **GitHub delays.** Scheduled runs can start several minutes late when GitHub is
  busy, so the server may still sleep now and then.
- **60-day rule.** GitHub turns off scheduled workflows in a public repo after 60 days
  with no commits. It emails a warning first; any commit, or **Enable workflow** on the
  Actions page, turns it back on.
- **Better alerts.** For a text message or phone alert, or checks from several
  countries, add a free UptimeRobot monitor on the same two addresses. It can run
  alongside this workflow.
- **Paid server.** On a paid Render plan the server never sleeps, and this workflow is
  only needed for alerts.
