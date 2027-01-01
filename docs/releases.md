# ARM64 releases

Publication stops at GHCR. Nothing here contacts the game server or runs migrations.
The [workflow](../.github/workflows/playtest.yml) runs the existing required
`playtest` on PRs with read-only repository access. Only a protected main push
in this public upstream repository can run the dependent publisher. Manual tests
cannot release. Main workflows serialize, with one pending run that GitHub may
replace during bursts. A stale run checks the live head before work and again
before updating the complete tag.

## Operator setup

1. Protect main, require PR review and `playtest`, block force pushes and review
   workflow and release code as trusted code. Allow standard GitHub-hosted ARM
   runners, the pinned actions, job-token package and attestation writes and OIDC.
2. Set repository **variable** `VITE_CLERK_PUBLISHABLE_KEY` to the public frontend
   key. It ships in the browser bundle. Never supply a secret key, .env, private
   registry config or production database URL. Only this public argument enters
   Docker builds. Keep credentials outside source and public assets.
3. For the first release only, set `RELEASE_BOOTSTRAP_SHA` to the full tested
   current main commit and rerun its original push workflow after merge. Without
   an existing complete release the normal lookup fails closed. The exact override
   builds both components. Remove it immediately after success. If main advanced,
   use the current push instead.
4. Check the three packages under `ghcr.io/sahel1337/solara-core-2` named
   `frontend`, `backend`, and `release`. Keep new packages private by default.
   Grant this repository Actions write access to any pre-existing packages.
   Grant the separate reader package read access and authenticate Docker with
   a dedicated read-only classic PAT with read:packages via password-stdin.
   Authenticate gh separately for reading public attestations. Never transfer
   the publishing token. Public package visibility requires a separate owner decision.

## Consumer contract and first publication check

Use [fixture.json](../.github/release/fixture.json) for parsing tests only.
The complete tag is a discovery pointer to a scratch image containing only
`/release.json`. Treat all tags, including full Git SHA tags, as mutable.
Use the release digest from the successful job summary for initial verification.
For discovery, resolve `release:complete` to a digest and pin it before retrieval.
Never execute the manifest image. On an ARM64 verification host with recent
Docker, jq and [GitHub CLI](https://cli.github.com/manual/gh_attestation_verify),
set MANIFEST_DIGEST to that sha256 digest and EXPECTED_SHA to the independently
checked release commit from the main push. Run in an empty temporary directory.

```bash
set -euo pipefail
repo=SaHeL1337/solara-core-2
root=ghcr.io/sahel1337/solara-core-2
ref="$root/release@${MANIFEST_DIGEST:?}"
docker pull "$ref"
id=$(docker create "$ref" /unused)
docker cp "$id:/release.json" release.json
docker rm "$id"
verify() {
  gh attestation verify "$1" --repo "$repo" --deny-self-hosted-runners \
    --signer-workflow "$repo/.github/workflows/playtest.yml" \
    --source-ref refs/heads/main --source-digest "$2"
}
verify release.json "${EXPECTED_SHA:?}"
jq -e --arg repo "$repo" --arg sha "$EXPECTED_SHA" '
  .version == 1 and .repository == $repo and .commit == $sha and
  (.manual | test("^sha256:[0-9a-f]{64}$")) and
  all(.frontend,.backend; (.digest | test("^sha256:[0-9a-f]{64}$")) and
      (.commit | test("^[0-9a-f]{40}$")))' release.json
for name in frontend backend; do
  image="$root/$name@$(jq -er ".$name.digest" release.json)"
  docker pull --platform linux/arm64 "$image"
  verify "oci://$image" "$(jq -er ".$name.commit" release.json)"
done
```

Check the signed run and attempt against the successful main push in Actions,
including the exact playtest SHA and summary digest. Reject unknown formats,
missing attestations, mismatches and rollbacks. Require main ancestry and forward
progress from the last accepted commit. A docs-only head may be newer than the
release. Each component records its own original build commit, which can be
older than the manifest. Use only the verified digest references. The backend
commands are `node dist/server.js`, `node dist/worker.js` and `node dist/bot.js`.

**Manual gate** — Require exact equality between signed `manual` and a durable
operator-approved fingerprint held outside CI. Missing baseline also blocks.
Review schema, SQL, data scripts, Compose, proxy and ops changes since the
acknowledged commit. Complete any manual work separately, then explicitly
record that reviewed fingerprint and commit on the deployer. Never advance it
on publication or app rollout. App-only merges retain the changed fingerprint.
Do not enable any deployment service until the first digest checks and manual
acknowledgement succeed.

## Recovery and maintenance

The [planner](../.github/release/release.py) hashes tracked paths, modes and
blob IDs plus the public key for the frontend. Keep its file lists in sync with
Docker COPYs, ignore files and new migration paths. Floating base updates alone
do not trigger builds. Change the Dockerfile to refresh a base deliberately.
Manual-only changes publish a manifest reusing both images. Equal inputs skip
publication. A failed push, smoke test or signature can leave unreferenced
tags. Ignore them. Retry the current main push after fixing the failure.
The next push compares the entire tree against the verified complete manifest,
even after a cancelled run followed by docs. Restore missing packages or use
the reviewed exact bootstrap override to rebuild both if the baseline is lost.

Run `python3 -B -m unittest discover -s .github/release` locally. On a PR check
that playtest runs and publish is skipped. After merge check the summary and
commands above, then confirm component reuse on the next single-app release.

## Cost controls

Each run uses one standard Linux playtest job (20 minute timeout). Eligible
pushes add one standard ARM job (30 minute timeout), zero to two application
builds and a tiny manifest. No scheduled polling, image artifacts, build
records or extra cache allowance. Browser failure diagnostics expire after
seven days. Keep GHCR versions referenced by complete, deployed and rollback
manifests, including older reused images. Review storage monthly and remove
only confirmed unreferenced versions after the rollback window.

[Public standard runners](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
and [GHCR storage and transfer](https://docs.github.com/en/billing/concepts/product-billing/github-packages)
are currently free. Keep paid cache expansion disabled and set zero spending
budgets with stop-usage enabled for metered Actions and Packages where available.
Disable publication before changing visibility. Private repositories are
blocked by the workflow pending cost, token access and attestation review.
