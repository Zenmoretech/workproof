# Uptime monitoring

## The GitHub check (built in)

The workflow `.github/workflows/uptime.yml` checks the live API and website **every
2 hours**. When either does not answer after a few tries, the run fails and GitHub
emails the person who added the workflow to the repo (the normal "workflow run
failed" email). Check that GitHub → Settings → Notifications → Actions is set to email
on failed workflows.

Why only every 2 hours: the deploy repo is private, and a private repo on GitHub's
free plan gets 2,000 Actions minutes a month. The normal checks on each push already
use some of them. Each uptime run counts as one or two minutes, so every 2 hours
costs about 400–700 minutes a month. If the repo is made public, minutes are free and
the schedule can go to every 10 minutes (`cron: '*/10 * * * *'`).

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

## Keeping the free API server awake: UptimeRobot

Render's free plan puts the API to sleep after 15 minutes with no visits, and the next
visitor waits 30–60 seconds while it wakes. To stop that, something must visit it
more often than every 15 minutes. The GitHub check is too infrequent for that, so use
a free UptimeRobot account:

1. Sign up at uptimerobot.com (free plan).
2. **Add New Monitor** → type **HTTP(s)** → name `WorkProof API` → URL
   `https://workproof-s8t7.onrender.com/api/v1/health` → interval **5 minutes** →
   choose your email for alerts → **Create Monitor**.
3. Add a second monitor the same way for the website, `https://workproof-p8gn.vercel.app/`.

UptimeRobot also emails when the site goes down and comes back, so the two checks
back each other up.

## Things to know

- **Free hours.** Render's free plan gives 750 instance hours a month per account. One
  server awake all month uses about 744, so keeping it awake fits only if it is the
  only free Render service in the account that stays awake.
- **GitHub delays.** Scheduled runs can start late when GitHub is busy.
- **60-day rule.** GitHub turns off scheduled workflows in a public repo after 60 days
  with no commits. It emails a warning first; any commit, or **Enable workflow** on the
  Actions page, turns it back on.
- **Paid server.** On a paid Render plan the server never sleeps, and monitoring is
  only needed for alerts.
