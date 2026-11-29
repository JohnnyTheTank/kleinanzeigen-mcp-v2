# Kleinanzeigen MCP Server — Search and Sell on Kleinanzeigen.de with AI Assistants

[![npm version](https://img.shields.io/npm/v/kleinanzeigen-mcp-v2?color=CB3837&logo=npm)](https://www.npmjs.com/package/kleinanzeigen-mcp-v2)
[![MCP 2026-07-28](https://img.shields.io/badge/MCP-2026--07--28-1C1917)](https://modelcontextprotocol.io/specification/2026-07-28)
[![Node.js >= 22](https://img.shields.io/badge/node-%3E%3D22-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](tsconfig.json)
[![CI](https://github.com/JohnnyTheTank/kleinanzeigen-mcp-v2/actions/workflows/ci.yml/badge.svg)](https://github.com/JohnnyTheTank/kleinanzeigen-mcp-v2/actions/workflows/ci.yml)
[![MIT licensed](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)

## ❌ Without Kleinanzeigen MCP

- ❌ The assistant cannot see what is offered near you right now, or what comparable items really sell for
- ❌ You open listing after listing to compare condition, shipping and seller
- ❌ You type every ad into the Kleinanzeigen form by hand, then do it again to republish or extend it

## ✅ With Kleinanzeigen MCP

The assistant searches Kleinanzeigen live and manages the ads in your own account.

```txt
Find a 28" Gazelle women's bike within 20 km of 10115 for at most 300 €, compare the 5 best offers.
```

```txt
I want to sell my Bosch PSR 18 drill (2 batteries, case, used twice). Check prices nearby, write the ad
from the photos in ~/Pictures/verkaufen and publish it after I approve.
```

```txt
Which of my ads expire this week? Extend them and mark the sofa as reserved.
```

Two parts work together:

- **Search** reads the public search and listing pages of kleinanzeigen.de directly. No account, no extra software.
- **Your ads** are files in a local workspace. Publishing, updating, deleting, reserving, extending and importing
  are done by [kleinanzeigen-bot](https://github.com/Second-Hand-Friends/kleinanzeigen-bot), which drives a
  browser signed in to your account. This server writes the ad files, starts the bot and reports the result.

## 🚀 Installation

> [!NOTE]
> **Searching works right away.** For your own ads you also need
> [kleinanzeigen-bot](https://github.com/Second-Hand-Friends/kleinanzeigen-bot#installation) and a Chromium
> based browser (Chrome, Chromium or Edge).

### 1. Add the server to your client

The server is published on npm as [`kleinanzeigen-mcp-v2`](https://www.npmjs.com/package/kleinanzeigen-mcp-v2)
and runs with `npx` (Node.js 22 or later).

<details>
<summary><b>Claude Code</b></summary>

```bash
claude mcp add kleinanzeigen \
  --env KLEINANZEIGEN_BOT_USERNAME=you@example.com \
  --env KLEINANZEIGEN_BOT_PASSWORD=your-password \
  --env KLEINANZEIGEN_UPLOAD_DIRS=$HOME/Pictures/verkaufen \
  -- npx -y kleinanzeigen-mcp-v2
```

</details>

<details>
<summary><b>Claude Desktop</b></summary>

Add this to `claude_desktop_config.json` (Settings → Developer → Edit Config):

```json
{
  "mcpServers": {
    "kleinanzeigen": {
      "command": "npx",
      "args": ["-y", "kleinanzeigen-mcp-v2"],
      "env": {
        "KLEINANZEIGEN_BOT_USERNAME": "you@example.com",
        "KLEINANZEIGEN_BOT_PASSWORD": "your-password",
        "KLEINANZEIGEN_UPLOAD_DIRS": "/Users/you/Pictures/verkaufen"
      }
    }
  }
}
```

As an alternative, `npm run pack:mcpb` builds a one-click `.mcpb` bundle that asks for these values on install.

</details>

<details>
<summary><b>Cursor / VS Code / others</b></summary>

Any client that starts stdio servers works: command `npx`, arguments `-y kleinanzeigen-mcp-v2`, and the
environment variables from [Configuration](#️-configuration).

</details>

For search only, leave out the `KLEINANZEIGEN_BOT_*` variables, or set `KLEINANZEIGEN_READ_ONLY=true`.

### 2. Install kleinanzeigen-bot (for your own ads)

Download the release binary for your system from the
[kleinanzeigen-bot releases](https://github.com/Second-Hand-Friends/kleinanzeigen-bot/releases/tag/latest)
and put it on your `PATH`, or point `KLEINANZEIGEN_BOT_PATH` to it. Example for macOS on Apple silicon:

```bash
curl -L -o ~/.local/bin/kleinanzeigen-bot https://github.com/Second-Hand-Friends/kleinanzeigen-bot/releases/download/latest/kleinanzeigen-bot-darwin-arm64
```

```bash
chmod 755 ~/.local/bin/kleinanzeigen-bot
```

Check the asset names on the release page; they follow `kleinanzeigen-bot-<os>-<arch>`.

> [!IMPORTANT]
> The `latest` release of 2026-11-15 has no `draft` and `fields` commands, so `kleinanzeigen_save_drafts` and
> `kleinanzeigen_get_category_fields` need the
> [`preview` release](https://github.com/Second-Hand-Friends/kleinanzeigen-bot/releases/tag/preview) (same asset
> names, replace `latest` with `preview` in the URL). All other tools work with `latest`.
> `kleinanzeigen_check_setup` lists the tools your installed bot cannot run.

### 3. Sign in once

Kleinanzeigen asks for an SMS or e-mail code, and sometimes a CAPTCHA, the first time a browser signs in. Do
that once in a terminal, with the same environment as your MCP server:

```bash
KLEINANZEIGEN_BOT_USERNAME=you@example.com KLEINANZEIGEN_BOT_PASSWORD=your-password npx -y kleinanzeigen-mcp-v2 login
```

A browser window opens. Finish the sign-in there, then press ENTER in the terminal. The session is stored in the
workspace's browser profile (`~/Kleinanzeigen/.browser-profile`), so later runs work in the background
(headless). If Kleinanzeigen asks again later, the tools say so and you run `login` again.

Ask your assistant to run `kleinanzeigen_check_setup` to confirm everything is in place.

## 💡 Important Tips

### Set your contact data once

The postcode decides where your ads are shown. Fill in `ad_defaults.contact` in `~/Kleinanzeigen/config.yaml`
(created on first use, or with `npx -y kleinanzeigen-mcp-v2 init`), or pass `contact` with every ad.

### Public actions ask first

Publishing, updating and deleting online ads, and deleting local ad files, always need your confirmation:

- If your client supports elicitation, it shows a confirmation dialog.
- Otherwise the tool refuses until the model passes `confirm: true`, which it should do only after you approve.

Some clients advertise confirmation dialogs but answer them with an automatic "decline", so the action never
runs. If a publish fails with "The confirmation dialog was declined" although you saw no dialog, set
`KLEINANZEIGEN_CONFIRMATION=tool`. The server then shows no dialog and requires `confirm: true`; your client's
own tool approval (for example Claude Code's permission prompt for `kleinanzeigen_publish_ads`) is the checkpoint.

Drafts (`kleinanzeigen_save_drafts`) are private, so you can review an ad in your account before it goes live.

### Search politely

The server waits at least one second between requests to kleinanzeigen.de and identifies itself with an honest
User-Agent. Too many requests lead to blocks; the tools then return a clear error. Prefer one well-filtered
search over many broad ones.

### Add a rule

```txt
When I ask about buying or selling second-hand items in Germany, use the kleinanzeigen tools.
Before publishing anything, show me title, description, price and photos.
```

## 🛠️ Available Tools

### Search (no account needed)

| Tool | What it does |
|---|---|
| `kleinanzeigen_search` | Keywords, place + radius, price range, category, offer/wanted, private/commercial, sorting, pages of 25 |
| `kleinanzeigen_get_listing` | Full listing by id or URL: description, attributes, all images, shipping, location, public seller info |

### Your ads

| Tool | What it does |
|---|---|
| `kleinanzeigen_list_local_ads` | Ads in the workspace, with online id and the bot's status (draft, changed, due, …) |
| `kleinanzeigen_verify_ads` | Offline check of `config.yaml` and the ad files |
| `kleinanzeigen_list_my_ads` | Ads in your Kleinanzeigen account: id, title, status, expiry |
| `kleinanzeigen_get_category_fields` | Form fields of a category, including `special_attributes` keys and values |
| `kleinanzeigen_create_ad` | Writes a new ad file and copies its images (local only) |
| `kleinanzeigen_update_ad` | Changes fields of a local ad file |
| `kleinanzeigen_delete_local_ad` | Removes an ad folder from the workspace (asks first) |
| `kleinanzeigen_publish_ads` | Publishes ads, or re-posts them with `republish: true` (asks first) |
| `kleinanzeigen_save_drafts` | Saves new ads as private drafts in your account |
| `kleinanzeigen_update_online_ads` | Applies local changes to online ads in place (asks first) |
| `kleinanzeigen_set_ads_reserved` | Marks ads as reserved, or active again |
| `kleinanzeigen_extend_ads` | Extends ads that expire within 8 days |
| `kleinanzeigen_delete_online_ads` | Deletes ads from your account (asks first) |
| `kleinanzeigen_import_online_ads` | Downloads ads from your account into the workspace |
| `kleinanzeigen_check_setup` | Bot found? Workspace, credentials, browser session, next steps |

With `KLEINANZEIGEN_READ_ONLY=true` only the read tools are registered.

### Resources & prompts

- `kleinanzeigen://guide/ad-fields`: how to fill in every ad field, with allowed values
- `kleinanzeigen://local-ad/{name}`: a local ad as JSON (listable)
- Prompts `find_deal` (search and compare) and `create_ad` (price research, write, publish)

## ⚙️ Configuration

| Variable | Default | Meaning |
|---|---|---|
| `KLEINANZEIGEN_BOT_USERNAME` / `KLEINANZEIGEN_BOT_PASSWORD` | – | Your Kleinanzeigen login, read by the bot through `config.yaml` |
| `KLEINANZEIGEN_WORKSPACE` | `~/Kleinanzeigen` | `config.yaml`, `ads/` and the browser profile |
| `KLEINANZEIGEN_BOT_PATH` | `kleinanzeigen-bot` on `PATH` | The bot executable |
| `KLEINANZEIGEN_UPLOAD_DIRS` | – | Comma-separated folders whose images may be used in ads |
| `KLEINANZEIGEN_READ_ONLY` | `false` | Register only read tools |
| `KLEINANZEIGEN_HEADLESS` | `true` | `false` shows the bot's browser window |
| `KLEINANZEIGEN_CONFIRMATION` | `elicitation` | `tool` skips the server's confirmation dialog and requires `confirm: true` |
| `KLEINANZEIGEN_BOT_TIMEOUT_MS` | `600000` | Limit for one bot run |
| `KLEINANZEIGEN_TIMEOUT_MS` | `20000` | Limit for one kleinanzeigen.de page request |
| `KLEINANZEIGEN_MIN_INTERVAL_MS` | `1000` | Minimum pause between page requests |
| `LOG_LEVEL` | `info` | Logs go to stderr |

The workspace layout:

```txt
~/Kleinanzeigen/
├── config.yaml                    kleinanzeigen-bot configuration (yours to edit, never overwritten)
├── .kleinanzeigen-mcp-run.yaml    derived per run (scope and headless switch)
├── .browser-profile/              signed-in browser session
└── ads/
    └── damenrad-28-zoll/
        ├── ad_damenrad-28-zoll.yaml
        └── images/01-front.jpg
```

The ad files are plain kleinanzeigen-bot files, so you can also run the bot yourself in that folder.

## 📐 MCP 2026-07-28 Compliance

- **Protocol negotiation:** `server/discover` and the per-request `_meta` envelope are handled by the SDK
  (`@modelcontextprotocol/server` v2). 2025-era clients fall back to `initialize` and are served from the same code.
- **Multi-round-trip requests (MRTR):** confirmations return `input_required` with an embedded elicitation. On
  2025-era connections the SDK turns that into an `elicitation/create` request.
- **Structured output:** every tool has an `outputSchema` and returns matching `structuredContent`.
- **Progress:** long bot runs send `notifications/progress` when the client passes a progress token.
- **Cache hints** on `tools/list`, `prompts/list`, resource templates, `server/discover` and resource reads.
- **Deterministic tool order** and **no deprecated features** (logs go to stderr, no sampling or roots).

## 🔒 Security

- **Credentials** stay in your MCP configuration and the bot's environment. The model never sees or types them,
  and the server never logs them. The sign-in itself happens in the bot's browser.
- **Confirmation** for public and destructive actions (see [Important Tips](#public-actions-ask-first)).
- **Local files:** images are only read from `KLEINANZEIGEN_UPLOAD_DIRS`, never from hidden folders, symlinks are
  resolved first, and only JPG/PNG/WebP up to 20 MB are accepted.
- **Page requests** go to kleinanzeigen.de only, never carry cookies, and are rate limited.
- **Bot runs** are serialized, time limited, cancellable, get no stdin and run with the workspace as working
  directory. The workspace is created with mode `0700`.
- **stdio only:** the server needs your local browser profile and files, so there is no HTTP mode.

## 🧑‍💻 Development

```bash
npm run dev          # stdio via tsx
npm test             # vitest: parsers, all tools against a fake bot, both protocol eras
npm run lint         # biome
npm run typecheck
npm run inspect      # MCP Inspector against dist/index.js
```

The tests use synthetic HTML fixtures that mirror the live pages, and `test/helpers/fake-bot.mjs` in place of
kleinanzeigen-bot.

## ⚠️ Known Limitations

- **No official API:** search reads the HTML of kleinanzeigen.de. When Kleinanzeigen changes its pages, results
  can be incomplete until the parser is updated. Please open an issue.
- **Bot protection:** Kleinanzeigen may block too many requests (HTTP 429/403), or sign-ins from an IP range
  ("IP-Bereich vorübergehend gesperrt"). The tools report this; wait instead of retrying.
- **Manual sign-in steps** (SMS or e-mail code, CAPTCHA) cannot be done through MCP. Run
  `npx -y kleinanzeigen-mcp-v2 login` in a terminal.
- **Output parsing:** results of bot runs are read from the bot's console output. The server always returns the
  bot's `DONE:` line, warnings and the end of its log, so nothing is lost if a message format changes.
- **Bot versions differ:** the server reads `kleinanzeigen-bot help` once and answers tools whose command the
  installed bot lacks with a clear "needs a newer kleinanzeigen-bot" error instead of running it.
- **Online actions by id** (`delete`, `reserve`, `extend`) are carried out by the bot, which matches ids against
  your account; ads created elsewhere can be imported first with `kleinanzeigen_import_online_ads`.

## Disclaimer

This is an independent community project. It is not affiliated with, endorsed by or supported by Kleinanzeigen
(Kleinanzeigen GmbH / Adevinta) or the kleinanzeigen-bot project. Automated access may conflict with the
Kleinanzeigen terms of use and can lead to restrictions of your account. Use it in moderation, for your own
account only, and at your own risk.

kleinanzeigen-bot is licensed under AGPL-3.0 and is installed and run separately; this server only starts it as
an external program.

## 📄 License

[MIT](./LICENSE)
