# AGENTS.md

## Finishing a change

Run these steps in order before every commit:

1. **README**: when the change is user-visible (commands, menus, keybindings, settings, features, install or upgrade steps), update `README.md` so every affected section matches the new behaviour. Internal-only changes (refactors, tests, agent docs) skip this step. Done when no README line contradicts the change.
2. **Version & CHANGELOG**: for every new feature or bug fix, bump the patch version in `package.json` and add a matching `## <version> (<date>)` entry at the top of `CHANGELOG.md`.
3. **Tests**: `npm test` passes.
4. **Code review**: run the `/code-review` skill with fixed point `origin/main`. Spec source: the change's `CHANGELOG.md` entry plus the user's request. Done when both the Standards and Spec reports are shown to the user.
5. **Findings**: ask the user which findings to fix, fix those, and repeat steps 3–4 for the fixes. Commit once the user accepts the remaining findings.
6. **Package & Deploy to VS Code**: for every new feature or bug fix, run `npm run package` to build `argano-oracle-cpq-bml-<version>.vsix` and deploy it to VS Code with `code --install-extension argano-oracle-cpq-bml-<version>.vsix --force`.

## Agent skills

### Issue tracker

GitHub Issues in `singhramandeep/arganoCPQExtension`, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
