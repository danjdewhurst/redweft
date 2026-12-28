# Redweft release site

[Redweft](https://redweft.ddewhurst.com/) lists published GitHub releases by
publication time, including prereleases such as `v0.1.0-alpha.16`. Each version
uses its tagged README, guides, starter, tracker image and source links. The
quick start checks out the selected tag. GitHub supplies the notes, source
archives and uploaded assets.

## Build

With Node.js 24, npm, Git and an authenticated GitHub CLI, run from this directory

```sh
git fetch origin --tags
npm ci
npm run build
npm test
```

The output in `dist/` is ready to serve at the domain root. To rebuild offline
after installing dependencies and fetching tags, save a release list first.

```sh
gh api --paginate --slurp repos/danjdewhurst/redweft/releases | jq 'add' > /tmp/redweft-releases.json
npm run build -- /tmp/redweft-releases.json
npm test
```

## Publish

The site workflow tests pull requests without deployment credentials. On
release changes and site changes on main, it builds with the generator from
main and publishes only after validation. Use the manual workflow on main
after late asset uploads or a release made with the built-in GitHub Actions
token, which can suppress release events.

Cloudflare Pages uses the Direct Upload project `redweft` and production
branch `main`. GitHub Actions needs the variable `CLOUDFLARE_ACCOUNT_ID` and
the secret `CLOUDFLARE_API_TOKEN` with Pages Edit. Associate the custom domain
in Pages before pointing its CNAME at `redweft.pages.dev`. Keep DNS credentials
out of GitHub.
