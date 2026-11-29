# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [1.0.1] - 2026-11-29

### Fixed

- `kleinanzeigen_search` no longer mixes in the suggestions Kleinanzeigen appends below the matches (wider radius
  or looser match). `items` and `total` now agree; the suggestions are returned separately as `nearby_items`.
- Card labels such as "Gesuch" are no longer reported as shipping. Results carry `wanted: true` for wanted ads
  and other labels in `tags`.

## [1.0.0] - 2026-11-29

First release.

### Added

- `kleinanzeigen_search` and `kleinanzeigen_get_listing`: search kleinanzeigen.de by keyword, place and radius,
  price, category, offer/wanted and seller type, and read full listings. Rate limited, with clear errors when
  Kleinanzeigen's bot protection blocks a request.
- Own ads through [kleinanzeigen-bot](https://github.com/Second-Hand-Friends/kleinanzeigen-bot): create, change
  and check ad files locally; publish, re-post, save as draft, update, reserve, extend, delete and import online
  ads; list the ads in your account; read the form fields of a category.
- Confirmation (elicitation, or `confirm: true`) before public and destructive actions.
- `kleinanzeigen-mcp-v2 login` and `init` commands, and `kleinanzeigen_check_setup`.
- Resources (ad field guide, local ads) and prompts (`find_deal`, `create_ad`).
- MCP 2026-07-28 with fallback for 2025-era clients.
- Detection of the commands the installed kleinanzeigen-bot offers: tools whose command is missing (`draft` and
  `fields` are not in the 2026-11-15 `latest` release) fail with a clear hint to install a newer bot, and
  `kleinanzeigen_check_setup` lists them.
- `KLEINANZEIGEN_CONFIRMATION=tool` for clients that decline the confirmation dialog automatically: no dialog,
  `confirm: true` plus the client's tool approval. A declined dialog now says so and points to the setting.
- A clear hint when a category needs one more selection (e.g. `210/217` → `210/217/herren`), naming the allowed
  sub-paths.

Tested with a real account against kleinanzeigen-bot `2026+2687db6` (`latest`, 2026-11-15: sign-in, `list`,
`verify`, `status`) and `2026+4669aa2` (`preview`, 2026-11-29: also `fields`, `draft` and `publish` of a real ad
with photo, category attributes and pickup location).
