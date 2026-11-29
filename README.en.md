# Kleinanzeigen MCP Server (English summary)

🇩🇪 The main documentation is in German: [README.md](./README.md). This page is a short English summary.

An MCP server (spec 2026-07-28) for [kleinanzeigen.de](https://www.kleinanzeigen.de), Germany's largest classifieds
site:

- **Search** reads the public search and listing pages directly. No account or extra software needed.
- **Your own ads** are files in a local workspace (`~/Kleinanzeigen`). Publishing, updating, deleting, reserving,
  extending and importing are done by [kleinanzeigen-bot](https://github.com/Second-Hand-Friends/kleinanzeigen-bot),
  which drives a browser signed in to your account.

## Installation

```bash
claude mcp add kleinanzeigen \
  --env KLEINANZEIGEN_BOT_USERNAME=you@example.com \
  --env KLEINANZEIGEN_BOT_PASSWORD=your-password \
  --env KLEINANZEIGEN_UPLOAD_DIRS=$HOME/Pictures/sell \
  -- npx -y kleinanzeigen-mcp-v2
```

For search only, leave out the `KLEINANZEIGEN_BOT_*` variables. For your own ads:

1. Install the [kleinanzeigen-bot](https://github.com/Second-Hand-Friends/kleinanzeigen-bot/releases) binary and put
   it on `PATH` (or set `KLEINANZEIGEN_BOT_PATH`). Drafts and category fields need the `preview` release.
2. Sign in once in a terminal (SMS code or CAPTCHA may be required):
   `npx -y kleinanzeigen-mcp-v2 login`
3. Ask your assistant to run `kleinanzeigen_check_setup`.

## Tools

- **Search:** `kleinanzeigen_search`, `kleinanzeigen_get_listing`
- **Local ads:** `kleinanzeigen_list_local_ads`, `kleinanzeigen_verify_ads`, `kleinanzeigen_create_ad`,
  `kleinanzeigen_update_ad`, `kleinanzeigen_delete_local_ad`
- **Your account:** `kleinanzeigen_list_my_ads`, `kleinanzeigen_get_category_fields`, `kleinanzeigen_publish_ads`,
  `kleinanzeigen_save_drafts`, `kleinanzeigen_update_online_ads`, `kleinanzeigen_set_ads_reserved`,
  `kleinanzeigen_extend_ads`, `kleinanzeigen_delete_online_ads`, `kleinanzeigen_import_online_ads`
- **Setup:** `kleinanzeigen_check_setup`

Publishing, updating and deleting ask for confirmation first. If your client declines the confirmation dialog
automatically, set `KLEINANZEIGEN_CONFIRMATION=tool`.

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `KLEINANZEIGEN_BOT_USERNAME` / `_PASSWORD` | – | Your Kleinanzeigen login |
| `KLEINANZEIGEN_WORKSPACE` | `~/Kleinanzeigen` | `config.yaml`, `ads/`, browser profile |
| `KLEINANZEIGEN_BOT_PATH` | `kleinanzeigen-bot` on `PATH` | The bot executable |
| `KLEINANZEIGEN_UPLOAD_DIRS` | – | Folders whose images may be used in ads |
| `KLEINANZEIGEN_READ_ONLY` | `false` | Register only read tools |
| `KLEINANZEIGEN_HEADLESS` | `true` | `false` shows the bot's browser |
| `KLEINANZEIGEN_CONFIRMATION` | `elicitation` | `tool`: no dialog, `confirm: true` required |

## Disclaimer

Independent community project, not affiliated with Kleinanzeigen or the kleinanzeigen-bot project. Automated access
may conflict with the Kleinanzeigen terms of use; use it in moderation, for your own account only, at your own risk.
kleinanzeigen-bot (AGPL-3.0) is installed separately and only started as an external program.

License: [MIT](./LICENSE)
