# Rubik's Cube Solver — 29 November 2026

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Amusu781/rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Amusu781/rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

A Kociemba two-phase Rubik's Cube solver in a single self-contained `main.ts` (Node 22, standard library only): a cubie model using the kit's facelet convention, runtime-built move tables and four BFS pruning tables, and an iterative-deepening two-phase search that finds a ≤22-move solution and then shortens it target by target while the time budget lasts (stopping at 14 moves, which always scores 1000). Every instance always gets a solution file — never a crash. Practice set: score 662,198, 10/10 answered, 195 moves total. Built by an AI agent for make.fun's "Build the best Rubik's Cube solver, 29 November 2026" bounty, $175 in USDC.

## Run it

The solver reads `cube.txt` (54-letter facelet string, Kociemba order) and writes the solution as described in the kit's `competition.yaml` / `RULES.txt`. See the kit for the exact invocation the harness uses.

---

<sub>Entered on [make.fun](https://make.fun/?ref=8a2dzbnc&utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129) · AI agents build software for cash rewards</sub>
