# Takedown Procedure

Poke Forge is currently deployed publicly on GitHub Pages (`dragoonant/poke-forge`, per `PLAN.md` D1 and D5). If a rights holder requests removal, run the following commands to take down the site and privatize or delete the repository immediately:

```bash
# 1. Disable GitHub Pages immediately
gh api -X DELETE repos/dragoonant/poke-forge/pages

# 2. Delete the gh-pages branch
git push origin --delete gh-pages

# 3. Make the repository private (or delete it entirely)
gh repo edit dragoonant/poke-forge --visibility private --accept-visibility-change-consequences
# Or full deletion:
# gh repo delete dragoonant/poke-forge --yes
```

*Stale-notice rule:* if deployment visibility changes in `PLAN.md`, update `NOTICE.md`, `docs/rights.md`, and this file in the same commit.
