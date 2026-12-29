# Redweft release site

[Redweft](https://redweft.ddewhurst.com/) lists published GitHub releases by
publication time, including prereleases such as `v0.1.0-alpha.16`. Each version
uses its tagged README, guides, starter, tracker image and source links. The
quick start checks out the selected tag. GitHub supplies the notes, source
archives and uploaded assets.

Use **Version** in the sidebar to open the same guide in another release.
The menu lists releases that contain the same source file, newest first.
When a guide exists in only one release, the sidebar shows its tag and a
link to all releases.

The [Blood generator](src/main.blood) reads guides and images in one Git
batch per tag. It renders guides with Blood’s `md` and `html` packages. It uses
[Redweft’s static site generator](../docs/static-sites.md) for every page and
asset. It checks local links, anchors, metadata, downloads and icons before
swapping the staged directory into `site/dist/`. A failed check leaves the
previous build in place. Staging skips per-file disk syncs. Regenerate the
site after a power loss.

## Build

Use Blood 0.0.25 with its matching `std-store`, Git, jq and OpenSSL 3 on
Linux. Run from the repository root with `origin` pointing to Redweft.
Set `GH_TOKEN` or `GITHUB_TOKEN` for authenticated API requests. Otherwise
the generator reads public releases under GitHub’s anonymous rate limit.

```sh
blood pkg fetch
blood test --frozen sitegen
blood build sitegen.main --dev --frozen -o ./build/sitegen
releases=$(mktemp)
(
  set -e
  ./build/sitegen --releases > "$releases"
  jq -r '.[].tag_name | "refs/tags/\(.):refs/tags/\(.)"' "$releases" > "$releases.refs"
  if [ -s "$releases.refs" ]; then
    git fetch --atomic --no-tags --no-recurse-submodules origin --stdin < "$releases.refs"
  fi
  ./build/sitegen "$releases"
  printf '%s\n' "$releases"
)
```

A release can appear while the tools compile. Save the list first, then
ask Git for the tags in that snapshot. A missing or moved tag stops the
fetch even if you have a local copy. Check the tag on GitHub before you
retry. Other local tags stay in place.

The output in `site/dist/` is ready to serve at the domain root. The Latin
variable font comes from `@fontsource-variable/inter` 6.0.1. Its
[licence](public/inter-license.txt) ships with the font.

## Rebuild offline

Keep the file named by `$releases` from the build above. The `--releases`
command reads all pages, skips drafts and writes a JSON list to standard
output. The generator also accepts paginated and flat GitHub release lists.

With the tags, dependencies and saved list in place, rebuild without network
access. Set `releases` to the saved path if you open a new shell.

```sh
BLOOD_OFFLINE=1 blood build sitegen.main --dev --frozen -o ./build/sitegen
./build/sitegen "$releases"
```

## Package the starter

Run this from the root of the reviewed commit that supplies the starter. To pin the starter to the new release, create and verify the tag first. In a follow-up PR, update the starter manifest, lock and README together. Run the installation checks with the new tag. Use that merged commit for the archive and record its ID in the release notes. The tagged checkout keeps the previous pin for upgrade tests.

Use Git with `git archive --mtime`, GNU tar, `sha256sum` and the [starter prerequisites](../starter/README.md). The archive includes only the tracked starter and the project licence. The dependency stays pinned to the published version in the starter lock file.

```sh
set -eu
rev=$(git rev-parse --verify HEAD)
out=$(mktemp -d)
git show "$rev:LICENSE" > "$out/LICENSE"
git archive --format=tar.gz --mtime="$(git show -s --format=%cI "$rev")" \
  --prefix=redweft-starter/ --add-file="$out/LICENSE" "$rev:starter" \
  > "$out/redweft-starter.tar.gz"
(
  cd "$out"
  sha256sum redweft-starter.tar.gz > redweft-starter.tar.gz.sha256
  sha256sum -c redweft-starter.tar.gz.sha256
  tar -xzf redweft-starter.tar.gz
  cd redweft-starter
  blood pkg fetch
  export BLOOD_OFFLINE=1
  blood check --frozen
  blood lint --frozen
  blood test --frozen
)
printf '%s\n' "$out"
```

Attach `redweft-starter.tar.gz` and `redweft-starter.tar.gz.sha256` from the printed directory to the same release. The site lists uploaded files on the release page. Check both downloads before announcing the release.

## Publish

The site workflow tests pull requests without deployment credentials. On
release changes and site changes on main, it builds with the generator from
main and publishes only after validation. Use the manual workflow on main
after late asset uploads or a release made with the built-in GitHub Actions
token, which can suppress release events.

The generator and [publisher](src/publish/main.blood) use Blood’s HTTP
package for requests and responses. The [TLS transport](src/https/client.blood)
uses `openssl s_client` to verify the server certificate and hostname because
Blood 0.0.25 marks its TLS implementation as unsuitable for production.

The publisher uploads missing assets, submits the manifest and host
configuration, then checks the deployment status. Cloudflare Pages uses the
Direct Upload project `redweft` and production branch `main`. GitHub Actions
needs the variable `CLOUDFLARE_ACCOUNT_ID` and
the secret `CLOUDFLARE_API_TOKEN` with Pages Edit. Associate the custom domain
in Pages before pointing its CNAME at `redweft.pages.dev`. Keep DNS credentials
out of GitHub.
