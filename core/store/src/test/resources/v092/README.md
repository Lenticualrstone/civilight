# v0.9.2 fixtures

`settings.json` is hand-written to hold the values 0.9.2 stored for the rail, the closed side panels and the
two-pane ratio that 0.9.3 stops reading: `miniRailProject` (with `checks`, `cast`, `timeline`), a re-ordered
`miniRailScript`, `miniRailSide = right`, `panelClosed = {checks, world}` and `paneSplit.checks`.

`domain/library/src/test/resources/v092/rich.civilight` was written by the code of `main` at the `v0.9.2-claude`
tag (f6bd5fc) with a throwaway generator test that was not committed: the example project plus two live and one
trashed 복선 (one with a payoff), a block 할 일 (one open, one done), tagKeys on a place and a faction, written
with `includeTrash = true`. It also holds the example's two 점검 확인 and its world and story events.

Do not regenerate these from the current branch.
