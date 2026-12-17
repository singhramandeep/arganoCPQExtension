# Project Size and Effort Report

Generated from the workspace on Thursday, Dec 10, 2026.

## Scope

- Included: every text file in the repo, excluding .git, 
ode_modules, dist, .vscode-test, .vsix build artifacts, and binary files (.png, .zip).
- Excluded from this count by request: scan-report/, scripts/, and esources/. They are still in the repo.
- Comment counting covers .ts, .js, and .mjs only, using // and /* */. Other file types have no comment count.
- Code lines = total lines minus blank lines minus comment lines.

## Lines by area

| Area | Files | Total | Blank | Comment | Code |
|---|---|---|---|---|---|
| src | 71 | 7193 | 780 | 206 | 6207 |
| test/fixtures (data) | 115 | 5863 | 494 | 0 | 5369 |
| (root files) | 13 | 4058 | 106 | 0 | 3952 |
| test | 46 | 3663 | 432 | 16 | 3215 |
| samples | 21 | 3005 | 217 | 0 | 2788 |
| docs | 5 | 170 | 54 | 0 | 116 |
| .vscode | 1 | 15 | 0 | 0 | 15 |
| **Grand total** | **272** | **23967** | **2083** | **222** | **21662** |

## Hand-written TypeScript (excluding test fixtures)

- Code lines in .ts files under src/ and 	est/: **9422** (about 9.4 KLOC)

## Effort estimates

### 1. Recorded AI-assisted session time

- One earlier recorded chat for this project, 98 user turns, Dec 7 23:55 to Dec 10 01:32.
- Active time, counting gaps between user turns up to 30 minutes: **about 7.8 h**.
- Sensitivity: 4.9 h (10-minute cap) to 10.9 h (60-minute cap).
- This covers chat time only. Work done outside the chat is not included.

### 2. Benchmark for hand-written code

- Basic COCOMO, organic mode: effort = 2.4 x KLOC^1.05 person-months, at 152 hours per person-month.
- Result: about 25.3 person-months, or about **3845 hours** of traditional development.

### Combined reading

- The code represents about 3845 hours of traditional development effort.
- The recorded AI-assisted chat accounts for about 7.8 hours of session time.
- Actual hours depend on work done outside the chat, which I cannot see.
