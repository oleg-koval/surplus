## [0.7.8](https://github.com/oleg-koval/surplus/compare/v0.7.7...v0.7.8) (2026-12-31)


### 🛠 Builds

* **deps-dev:** bump js-yaml from 4.3.2 to 4.3.3 ([#38](https://github.com/oleg-koval/surplus/issues/38)) ([fd7ef6d](https://github.com/oleg-koval/surplus/commit/fd7ef6dd7c4a143fda046c75bd0fa86e22fc3231))

## [0.7.7](https://github.com/oleg-koval/surplus/compare/v0.7.6...v0.7.7) (2026-12-31)


### 📚 Documentation

* disclose install telemetry and how to opt out ([#37](https://github.com/oleg-koval/surplus/issues/37)) ([cc41dd2](https://github.com/oleg-koval/surplus/commit/cc41dd2dfcebfff222290cc70ba96e5b9a46b5d1))

## [0.7.6](https://github.com/oleg-koval/surplus/compare/v0.7.5...v0.7.6) (2026-12-31)


### 🛠 Builds

* **deps-dev:** bump vite from 8.3.3 to 8.4.6 ([#36](https://github.com/oleg-koval/surplus/issues/36)) ([c5befa4](https://github.com/oleg-koval/surplus/commit/c5befa41d42a5986c07ea61378dc309bbbd7c20e))

## [0.7.5](https://github.com/oleg-koval/surplus/compare/v0.7.4...v0.7.5) (2026-12-20)


### ♻️ Chores

* sync shared repo config ([#30](https://github.com/oleg-koval/surplus/issues/30)) ([93e92fe](https://github.com/oleg-koval/surplus/commit/93e92feea2a215f6802928e38ac47252cf6fbaf2))


### 🛠 Builds

* **deps-dev:** bump cross-spawn from 7.0.6 to 7.1.2 ([#33](https://github.com/oleg-koval/surplus/issues/33)) ([17b822a](https://github.com/oleg-koval/surplus/commit/17b822ac07af5b18743572fc4039bc2e8d7b52dd))

## [0.7.4](https://github.com/oleg-koval/surplus/compare/v0.7.3...v0.7.4) (2026-11-02)


### 🐛 Bug Fixes

* **install:** keep hooks and statusline working when the recorded Node disappears ([#32](https://github.com/oleg-koval/surplus/issues/32)) ([1322156](https://github.com/oleg-koval/surplus/commit/13221565cc6d7c2656f245f0e1bb1b79a5bc224f))

## [0.7.3](https://github.com/oleg-koval/surplus/compare/v0.7.2...v0.7.3) (2026-10-31)


### ♻️ Chores

* sync shared repo config ([#29](https://github.com/oleg-koval/surplus/issues/29)) ([794a2e2](https://github.com/oleg-koval/surplus/commit/794a2e257002f976b9f00d23632458544035ffbc))


### 🛠 Builds

* **deps:** bump undici ([#27](https://github.com/oleg-koval/surplus/issues/27)) ([8751eb1](https://github.com/oleg-koval/surplus/commit/8751eb1618c16d22a38cdb2bcfbcac8b1c4f1920))

## [0.7.2](https://github.com/oleg-koval/surplus/compare/v0.7.1...v0.7.2) (2026-10-20)


### ♻️ Chores

* sync shared repo config ([#25](https://github.com/oleg-koval/surplus/issues/25)) ([5b9132e](https://github.com/oleg-koval/surplus/commit/5b9132e5f3a223887a726c1378fa589762b20f33))

## [0.7.1](https://github.com/oleg-koval/surplus/compare/v0.7.0...v0.7.1) (2026-10-12)


### 📚 Documentation

* add surplus demo screenshot to the README ([#23](https://github.com/oleg-koval/surplus/issues/23)) ([54ac87b](https://github.com/oleg-koval/surplus/commit/54ac87ba917bf45769d0497fe4ee6819c785538c))

# [0.7.0](https://github.com/oleg-koval/surplus/compare/v0.6.0...v0.7.0) (2026-10-11)


### ✨ Features

* explain pace-based premium routing at session start ([#22](https://github.com/oleg-koval/surplus/issues/22)) ([a3b2c98](https://github.com/oleg-koval/surplus/commit/a3b2c986bb02f98cfae808e5254e450989dfdbcb)), closes [#21](https://github.com/oleg-koval/surplus/issues/21)

# [0.6.0](https://github.com/oleg-koval/surplus/compare/v0.5.1...v0.6.0) (2026-10-10)


### ✨ Features

* expose persistent reserve in CLI and status ([#20](https://github.com/oleg-koval/surplus/issues/20)) ([fc8b1f8](https://github.com/oleg-koval/surplus/commit/fc8b1f8843f0c92a50514b1df3ba12a121d55c60))

## [0.5.1](https://github.com/oleg-koval/surplus/compare/v0.5.0...v0.5.1) (2026-10-10)


### 📚 Documentation

* add README badges and list releases on the site changelog ([#18](https://github.com/oleg-koval/surplus/issues/18)) ([55c09b4](https://github.com/oleg-koval/surplus/commit/55c09b43f82424797ac3ada636e357f8e79923b1))

# [0.5.0](https://github.com/oleg-koval/surplus/compare/v0.4.3...v0.5.0) (2026-10-10)


### ✨ Features

* debit each premium Claude launch against the cached sample ([#17](https://github.com/oleg-koval/surplus/issues/17)) ([fa4674a](https://github.com/oleg-koval/surplus/commit/fa4674a882d5f62caee19edf3e03034141935c25))

## Unreleased

### ✨ Features

* Claude launches routed to the premium model now add an estimated per-launch debit (`premiumLaunchDebitPercent`, default 1, 0 disables) to the cached weekly reading until the next statusline sample, limiting burst overshoot.
* explain pace-based premium routing in session-start notices, following a suggestion from [@globooost_hq](https://x.com/globooost_hq) ([#21](https://github.com/oleg-koval/surplus/issues/21)).

### 🐛 Bug Fixes

* `surplus forecast claude <N>` now explains that only a running Claude session's statusline saves a reading when none exists, instead of pointing at `surplus status claude`.

## [0.4.3](https://github.com/oleg-koval/surplus/compare/v0.4.2...v0.4.3) (2026-10-10)


### 📚 Documentation

* add FAQ and document the burst limit ([#16](https://github.com/oleg-koval/surplus/issues/16)) ([9e92aa7](https://github.com/oleg-koval/surplus/commit/9e92aa7f47221023af1c54150e90bc912a81b6e4))

## [0.4.2](https://github.com/oleg-koval/surplus/compare/v0.4.1...v0.4.2) (2026-10-09)


### 🐛 Bug Fixes

* Codex discovery, version flags, and silent automatic updates ([#14](https://github.com/oleg-koval/surplus/issues/14)) ([bbb4a73](https://github.com/oleg-koval/surplus/commit/bbb4a738b97d4547672a7ab0ec34748dae80de35))

## [0.4.1](https://github.com/oleg-koval/surplus/compare/v0.4.0...v0.4.1) (2026-10-09)


### 📚 Documentation

* add Surplus agent skill and guidance ([#13](https://github.com/oleg-koval/surplus/issues/13)) ([6a6cf3f](https://github.com/oleg-koval/surplus/commit/6a6cf3fdfa0f159aa59290230a48f3a295766d89))

# [0.4.0](https://github.com/oleg-koval/surplus/compare/v0.3.0...v0.4.0) (2026-10-09)


### ✨ Features

* add Hermes and Pi subscription routing ([#12](https://github.com/oleg-koval/surplus/issues/12)) ([b657953](https://github.com/oleg-koval/surplus/commit/b6579532e54e0e070eb6c6be81463a54e81abda3))

# [0.3.0](https://github.com/oleg-koval/surplus/compare/v0.2.0...v0.3.0) (2026-10-09)


### ✨ Features

* add reset-scoped workload forecasts ([#11](https://github.com/oleg-koval/surplus/issues/11)) ([caf75b1](https://github.com/oleg-koval/surplus/commit/caf75b155bd55f75a2dba3b0012eee5bfed3958a)), closes [#10](https://github.com/oleg-koval/surplus/issues/10)

# [0.2.0](https://github.com/oleg-koval/surplus/compare/v0.1.2...v0.2.0) (2026-10-08)


### ✨ Features

* pace-based routing and in-TUI notices ([#7](https://github.com/oleg-koval/surplus/issues/7)) ([#8](https://github.com/oleg-koval/surplus/issues/8)) ([cfb87d9](https://github.com/oleg-koval/surplus/commit/cfb87d9ef3e9a2cf66906ee28d3072f6cf103bcb))

# [0.2.0-beta.3](https://github.com/oleg-koval/surplus/compare/v0.2.0-beta.2...v0.2.0-beta.3) (2026-10-08)


### 🐛 Bug Fixes

* address PR [#7](https://github.com/oleg-koval/surplus/issues/7) review comments ([#9](https://github.com/oleg-koval/surplus/issues/9)) ([586e627](https://github.com/oleg-koval/surplus/commit/586e627694ca061e1a38cb900e1c36827567007a))

# [0.2.0-beta.2](https://github.com/oleg-koval/surplus/compare/v0.2.0-beta.1...v0.2.0-beta.2) (2026-10-08)


### 🐛 Bug Fixes

* reject invalid usage windows and malformed history samples ([763cff9](https://github.com/oleg-koval/surplus/commit/763cff90cbff1b8be4d197fb641b9332298fa15e))

# [0.2.0-beta.1](https://github.com/oleg-koval/surplus/compare/v0.1.2...v0.2.0-beta.1) (2026-10-08)


### ✨ Features

* pace-based routing and in-TUI notices ([#7](https://github.com/oleg-koval/surplus/issues/7)) ([56356db](https://github.com/oleg-koval/surplus/commit/56356db6f72b6bc6a7bdd68f3a247ac0a3e0fef4))

## [0.1.2](https://github.com/oleg-koval/surplus/compare/v0.1.1...v0.1.2) (2026-10-07)


### 🐛 Bug Fixes

* release complete uninstall cleanup ([2284d11](https://github.com/oleg-koval/surplus/commit/2284d112d3e88417a10721b0a79d89b8b682c59a))

## [0.1.1](https://github.com/oleg-koval/surplus/compare/v0.1.0...v0.1.1) (2026-10-07)


### ⚙️ Continuous Integrations

* publish to npm with trusted publishing ([bf7ad2c](https://github.com/oleg-koval/surplus/commit/bf7ad2c9cfa0f122de248d9d0121604f6c51d37f))
* publish to npm with trusted publishing ([54dfb1e](https://github.com/oleg-koval/surplus/commit/54dfb1ee6c3f2deb1489ac5e3302bd02c9362251))

# [0.1.0](https://github.com/oleg-koval/surplus/compare/v0.0.0...v0.1.0) (2026-10-07)


### ⚙️ Continuous Integrations

* release with semantic-release ([a464c02](https://github.com/oleg-koval/surplus/commit/a464c02d2bb4a7d42bdeb4e46d0fcb951fac89ea))
* release with semantic-release ([a49aa02](https://github.com/oleg-koval/surplus/commit/a49aa02d541e32dd1a9474c6282b5efb70842d93))


### ✨ Features

* add automatic Surplus model windows ([87edad6](https://github.com/oleg-koval/surplus/commit/87edad6839ed12356ea83776891079454f615d6d))
* **site:** redesign Surplus landing page ([2d436d2](https://github.com/oleg-koval/surplus/commit/2d436d25d8fdf16969cfc0be2aa2681e82e8fc35))


### 🐛 Bug Fixes

* preserve install state on capture failures ([3af5a02](https://github.com/oleg-koval/surplus/commit/3af5a02398bb1bfd47caffbdb431361487b21af2))
* tighten interactive routing and weekly-only Codex support ([6b0fba4](https://github.com/oleg-koval/surplus/commit/6b0fba41a0aeef8c147dfc12123735bdbf8a8e6a))


### 📚 Documentation

* add privacy-safe bug report template ([e7635d3](https://github.com/oleg-koval/surplus/commit/e7635d38a1da9acec9b0b7089ea600aeca08cbf8))
