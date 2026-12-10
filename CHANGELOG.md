# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-10

### Added

- Philips Dynalite lighting through an Ethernet gateway (PDEG, DDNG), on the
  local network: a preset selector per area, a dimmable light or a relay switch
  per channel, blinds and curtains driven by presets.
- Changes made on the bus (wall panels, timers, other systems) show up in Gladys
  at once; the levels are asked again after each preset and at a chosen
  interval.
- Scene trigger "Dynalite preset selected", for every area of the bus.
- Scene action "Select a Dynalite preset", with a fade of up to 1310 seconds.
- Dashboard widget "Dynalite presets": the presets of an area in one tap and its
  channels live.
- "Test the connection": the areas that answer, the areas seen on the bus and
  the mistakes of the areas setting.
- Names, messages and documentation in English, French, German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-dynalite/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-dynalite/releases/tag/v1.0.0
