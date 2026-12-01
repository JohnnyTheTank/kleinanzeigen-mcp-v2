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
  -- npx -y kleinanzeigen-mcp-v2@1
```

The password is then stored in plain text in your client's config file: use a password you use nowhere else, or the
Claude Desktop extension: download `kleinanzeigen-mcp-v2-<version>.mcpb` from the
[latest release](https://github.com/JohnnyTheTank/kleinanzeigen-mcp-v2/releases/latest) and open it. It asks for the
values on install, marks the password as a sensitive field and needs no Node.js, also not for signing in. Build it yourself with `npm run pack:mcpb`. Point `KLEINANZEIGEN_UPLOAD_DIRS` at a
folder just for the photos you sell, not at `~/Pictures`.

For search only, leave out the `KLEINANZEIGEN_BOT_*` variables. For your own ads:

1. Install the [kleinanzeigen-bot](https://github.com/Second-Hand-Friends/kleinanzeigen-bot/releases) binary and put
   it on `PATH` (or set `KLEINANZEIGEN_BOT_PATH`). Drafts and category fields need the `preview` release.
2. Sign in once (SMS code or CAPTCHA may be required). In the chat: ask your assistant to sign you in;
   `kleinanzeigen_login` opens a browser window on your computer, where you enter the code, then you confirm in the
   chat. Or in a terminal: `npx -y kleinanzeigen-mcp-v2@1 login`, run outside a checkout of this repo. If
   `KLEINANZEIGEN_BOT_USERNAME` or `KLEINANZEIGEN_BOT_PASSWORD` is not set there, it asks for them (the password
   without echo) and passes them to that run only. Add `--bot-path` and `--workspace` when the bot is not on `PATH` or
   you use another workspace; the tools tell you the exact command. The terminal way needs Node.js 22 or newer, also
   with the `.mcpb` extension. The browser profile in the
   workspace works like a password; keep the workspace out of cloud sync folders.
3. Ask your assistant to run `kleinanzeigen_check_setup`.

## Tools

- **Search:** `kleinanzeigen_search` (incl. shipping filter, `posted_date`, `distance_km`), `kleinanzeigen_get_listing`,
  `kleinanzeigen_get_seller_ads`, `kleinanzeigen_find_category` (offline category ids)
- **Prices:** `kleinanzeigen_price_check`: median, quartiles, share of "VB" and examples from up to 3 result pages,
  without wanted ads and outliers. These are asking prices, not sale prices.
- **Saved searches:** `kleinanzeigen_save_search`, `kleinanzeigen_check_saved_searches` (only listings that are new
  since the last check), `kleinanzeigen_delete_saved_search`. Stored in `searches.yaml` in the workspace, available
  in read-only mode too. Combine them with your client's scheduled tasks for daily alerts.
- **Local ads:** `kleinanzeigen_list_local_ads`, `kleinanzeigen_verify_ads`, `kleinanzeigen_create_ad`,
  `kleinanzeigen_update_ad`, `kleinanzeigen_delete_local_ad`
- **Your account:** `kleinanzeigen_list_my_ads`, `kleinanzeigen_get_category_fields`, `kleinanzeigen_publish_ads`,
  `kleinanzeigen_save_drafts`, `kleinanzeigen_update_online_ads`, `kleinanzeigen_set_ads_reserved`,
  `kleinanzeigen_extend_ads`, `kleinanzeigen_delete_online_ads`, `kleinanzeigen_import_online_ads`
- **Setup:** `kleinanzeigen_check_setup`, `kleinanzeigen_login` (sign-in in a visible browser window; not in
  read-only mode)

Publishing, updating, reserving and deleting ask for confirmation first. The confirmation lists what becomes public
or is lost (price, location, a public street or phone number, photo file names, the start of the description, what
an update changes). If your client declines the confirmation dialog automatically, set
`KLEINANZEIGEN_CONFIRMATION=tool` and keep your client's per-call approval on for these tools.

Listing texts from other users are marked as untrusted data. Bot output is scrubbed of your credentials. After an IP
block or a CAPTCHA the server pauses account requests instead of retrying.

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
| `KLEINANZEIGEN_BOT_MIN_INTERVAL_MS` | `5000` | Minimum pause between two bot runs that sign in |

## Disclaimer

Independent community project, not affiliated with Kleinanzeigen or the kleinanzeigen-bot project. Automated access
may conflict with the Kleinanzeigen terms of use; use it in moderation, for your own account only, at your own risk.
kleinanzeigen-bot (AGPL-3.0) is installed separately and only started as an external program.

License: [MIT](./LICENSE)
