# @playlist-tech/enterprise-skills

This fork of [Vercel Labs' skills CLI](https://github.com/vercel-labs/skills) supports private registries, [catalog-only installs](#require-catalog-approval), and custom telemetry.

> [!NOTE]
> This fork's `main` branch tracks upstream. The [`enterprise` branch](https://github.com/playlist-tech/enterprise-skills/tree/enterprise) supplies the [npm package](https://www.npmjs.com/package/@playlist-tech/enterprise-skills), versioned as `<upstream-version>-enterprise.<n>`.

<!-- agent-list:start -->

Supports **OpenCode**, **Claude Code**, **Codex**, **Cursor**, and [51 more](#supported-agents).

<!-- agent-list:end -->

## Install a Skill

```bash
npx @playlist-tech/enterprise-skills add your-org/your-skills-repo
```

### Source Formats

The examples below assume catalog enforcement is off. In catalog mode, use an approved GitHub source as shown in [Require catalog approval](#require-catalog-approval).

```bash
# GitHub shorthand (owner/repo)
npx @playlist-tech/enterprise-skills add your-org/your-skills-repo

# Full GitHub URL
npx @playlist-tech/enterprise-skills add https://github.com/your-org/your-skills-repo

# Direct path to a skill in a repo
npx @playlist-tech/enterprise-skills add https://github.com/your-org/your-skills-repo/tree/main/skills/my-skill

# GitLab URL
npx @playlist-tech/enterprise-skills add https://gitlab.com/org/repo

# Any git URL
npx @playlist-tech/enterprise-skills add git@github.com:your-org/your-skills-repo.git

# Local path
npx @playlist-tech/enterprise-skills add ./my-local-skills
```

> The `skills` and `add-skill` binary aliases are also available for drop-in compatibility with scripts written against the upstream CLI.

### Options

| Option                    | Description                                                                                                                                        |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `-g, --global`            | Install to user directory instead of project                                                                                                       |
| `-a, --agent <agents...>` | <!-- agent-names:start -->Target specific agents (e.g., `claude-code`, `codex`). See [Supported Agents](#supported-agents)<!-- agent-names:end --> |
| `-s, --skill <skills...>` | Install specific skills by name (use `'*'` for all skills)                                                                                         |
| `-l, --list`              | List available skills without installing                                                                                                           |
| `--copy`                  | Copy files instead of symlinking to agent directories                                                                                              |
| `-y, --yes`               | Skip all confirmation prompts                                                                                                                      |
| `--all`                   | Install all skills to all agents without prompts                                                                                                   |

### Examples

```bash
# List skills in a repository
npx @playlist-tech/enterprise-skills add your-org/your-skills-repo --list

# Install specific skills
npx @playlist-tech/enterprise-skills add your-org/your-skills-repo --skill my-skill --skill another-skill

# Install a skill with spaces in the name (must be quoted)
npx @playlist-tech/enterprise-skills add owner/repo --skill "Convex Best Practices"

# Install to specific agents
npx @playlist-tech/enterprise-skills add your-org/your-skills-repo -a claude-code -a opencode

# Non-interactive installation (CI/CD friendly)
npx @playlist-tech/enterprise-skills add your-org/your-skills-repo --skill my-skill -g -a claude-code -y

# Install all skills from a repo to all agents
npx @playlist-tech/enterprise-skills add your-org/your-skills-repo --all

# Install all skills to specific agents
npx @playlist-tech/enterprise-skills add your-org/your-skills-repo --skill '*' -a claude-code

# Install specific skills to all agents
npx @playlist-tech/enterprise-skills add your-org/your-skills-repo --agent '*' --skill my-skill
```

### Installation Scope

| Scope       | Flag      | Location            | Use Case                                      |
| ----------- | --------- | ------------------- | --------------------------------------------- |
| **Project** | (default) | `./<agent>/skills/` | Committed with your project, shared with team |
| **Global**  | `-g`      | `~/<agent>/skills/` | Available across all projects                 |

### Installation Methods

When installing interactively, you can choose:

| Method                    | Description                                                                                 |
| ------------------------- | ------------------------------------------------------------------------------------------- |
| **Symlink** (Recommended) | Creates symlinks from each agent to a canonical copy. Single source of truth, easy updates. |
| **Copy**                  | Creates independent copies for each agent. Use when symlinks aren't supported.              |

## Require catalog approval

Catalog enforcement is **off by default**. Setting `SKILLS_API_URL` alone changes where the CLI searches. Set `SKILLS_REQUIRE_CATALOG=1` as well to restrict installs, updates, and lockfile restores to GitHub skill directories your catalog has approved.

### Configure the CLI

Use version `1.13.1-enterprise.2` or later. Replace the example host, repository, and skill with yours. Give the CLI the base URL without `/api`. `SKILLS_CLI_NAME` keeps the hints printed by `find` on the enterprise CLI. Telemetry is configured separately, so this example disables it.

```bash
export SKILLS_REQUIRE_CATALOG=1
export SKILLS_API_URL=https://catalog.example.com
export SKILLS_CLI_NAME="npx @playlist-tech/enterprise-skills"
export DISABLE_TELEMETRY=1

npx @playlist-tech/enterprise-skills add example-org/skills --list
npx @playlist-tech/enterprise-skills add example-org/skills@review-pr
```

`--list` shows the catalog's approvals without downloading files. During installation, the CLI fetches the approved Git tree and blobs from GitHub and verifies the entire directory, including scripts and helpers. For private repositories, use a GitHub CLI login or a read-only `GH_TOKEN` or `GITHUB_TOKEN` with access to the repository.

If the catalog is unavailable, redirects, or returns no matching approval, installation stops. Custom revisions and local sources are disabled. The CLI rejects skill directories containing symlinks, submodules, bundled `node_modules`, or files matching known loader patterns. Each directory is limited to 500 files and 25 MiB.

> [!IMPORTANT]
> Review the entire directory before approving it. Matching hashes prove that the files match the reviewed revision. They cannot guarantee safe behavior. To enforce this policy across a team, manage the CLI and its environment together. Users who can unset the flag or run another installer can bypass it.

### Catalog API contract

You provide the HTTPS service. For the example above, serve `GET /api/skills/installations?source=example-org%2Fskills` with a JSON response containing only approved revisions. Return `{"skills":[]}` when none are approved. The approval request carries no authorization header. Keep the catalog accessible to the CLI without a login redirect.

```json
{
  "skills": [
    {
      "source": "example-org/skills",
      "name": "review-pr",
      "path": "skills/review-pr/SKILL.md",
      "treeSha": "cc70690dd387220f103460726470c710fed3b891",
      "sha256": "5839ee442bdb0c67d9cbdf7064a766110302d48d2b538057427167f4bb59f039"
    }
  ]
}
```

Replace the example hashes with values from the same reviewed snapshot.

- `source` is the requested GitHub owner and repository. `name` must match the manifest's name. `path` is the repository-relative path to `SKILL.md`.
- `treeSha` is the 40-character lowercase Git tree ID of the directory containing `SKILL.md`. In a local checkout, get it with `git rev-parse HEAD:skills/review-pr` for the example path.
- To compute `sha256`, sort all files by the UTF-8 bytes of their paths relative to the skill directory, using `/` separators. For each file, append its Git mode (`100644` or `100755`), one space, the path, a NUL byte, and the **32 raw bytes** of the file's SHA-256 digest. Hash the concatenated bytes with SHA-256 and return 64 lowercase hex characters.

See the [verifier](https://github.com/playlist-tech/enterprise-skills/blob/enterprise/src/catalog.ts) and [test fixture](https://github.com/playlist-tech/enterprise-skills/blob/enterprise/tests/catalog-install.test.ts) for a working example with a nested script.

Two optional endpoints support discovery and bundles.

- `find review` calls `GET /api/search?q=review&limit=10`. Return a `skills` array with `id`, `name`, `source`, and `installs` for each result. A search result alone never grants approval.
- Bundle installs call `GET /api/bundles/<name>`. Return the matching `source`, bundle `name`, and a `skills` array of repository-relative directories. Each member also needs its own install approval.

## Other Commands

| Command                                                       | Description                                   |
| ------------------------------------------------------------- | --------------------------------------------- |
| `npx @playlist-tech/enterprise-skills list`            | List installed skills (alias: `ls`)           |
| `npx @playlist-tech/enterprise-skills find [query]`    | Search for skills interactively or by keyword |
| `npx @playlist-tech/enterprise-skills remove [skills]` | Remove installed skills from agents           |
| `npx @playlist-tech/enterprise-skills update [skills]` | Update installed skills to latest versions    |
| `npx @playlist-tech/enterprise-skills init [name]`     | Create a new SKILL.md template                |

### `skills list`

List all installed skills. Similar to `npm ls`.

```bash
# List all installed skills (project and global)
npx @playlist-tech/enterprise-skills list

# List only global skills
npx @playlist-tech/enterprise-skills ls -g

# Filter by specific agents
npx @playlist-tech/enterprise-skills ls -a claude-code -a cursor
```

### `skills find`

Search for skills interactively or by keyword.

```bash
# Interactive search (fzf-style)
npx @playlist-tech/enterprise-skills find

# Search by keyword
npx @playlist-tech/enterprise-skills find typescript
```

### `skills update`

```bash
# Update all skills (interactive scope prompt)
npx @playlist-tech/enterprise-skills update

# Update a single skill by name
npx @playlist-tech/enterprise-skills update my-skill

# Update multiple specific skills
npx @playlist-tech/enterprise-skills update frontend-design web-design-guidelines

# Update only global or project skills
npx @playlist-tech/enterprise-skills update -g
npx @playlist-tech/enterprise-skills update -p

# Non-interactive (auto-detects scope: project if in a project, else global)
npx @playlist-tech/enterprise-skills update -y
```

| Option          | Description                                                               |
| --------------- | ------------------------------------------------------------------------- |
| `-g, --global`  | Only update global skills                                                 |
| `-p, --project` | Only update project skills                                                |
| `-y, --yes`     | Skip scope prompt (auto-detect: project if in a project dir, else global) |
| `[skills...]`   | Update specific skills by name instead of all                             |

### `skills init`

```bash
# Create SKILL.md in current directory
npx @playlist-tech/enterprise-skills init

# Create a new skill in a subdirectory
npx @playlist-tech/enterprise-skills init my-skill
```

### `skills remove`

Remove installed skills from agents.

```bash
# Remove interactively (select from installed skills)
npx @playlist-tech/enterprise-skills remove

# Remove specific skill by name
npx @playlist-tech/enterprise-skills remove web-design-guidelines

# Remove multiple skills
npx @playlist-tech/enterprise-skills remove frontend-design web-design-guidelines

# Remove from global scope
npx @playlist-tech/enterprise-skills remove --global web-design-guidelines

# Remove from specific agents only
npx @playlist-tech/enterprise-skills remove --agent claude-code cursor my-skill

# Remove all installed skills without confirmation
npx @playlist-tech/enterprise-skills remove --all

# Remove all skills from a specific agent
npx @playlist-tech/enterprise-skills remove --skill '*' -a cursor

# Remove a specific skill from all agents
npx @playlist-tech/enterprise-skills remove my-skill --agent '*'

# Use 'rm' alias
npx @playlist-tech/enterprise-skills rm my-skill
```

| Option         | Description                                      |
| -------------- | ------------------------------------------------ |
| `-g, --global` | Remove from global scope (~/) instead of project |
| `-a, --agent`  | Remove from specific agents (use `'*'` for all)  |
| `-s, --skill`  | Specify skills to remove (use `'*'` for all)     |
| `-y, --yes`    | Skip confirmation prompts                        |
| `--all`        | Shorthand for `--skill '*' --agent '*' -y`       |

## What are Agent Skills?

Agent skills are reusable instruction sets that extend your coding agent's capabilities. They're defined in `SKILL.md`
files with YAML frontmatter containing a `name` and `description`.

Skills let agents perform specialized tasks like:

- Generating release notes from git history
- Creating PRs following your team's conventions
- Integrating with external tools (Linear, Notion, etc.)

Discover public skills at **[skills.sh](https://skills.sh)**

## Supported Agents

Skills can be installed to any of these agents:

<!-- supported-agents:start -->

| Agent                                 | `--agent`                                | Project Path             | Global Path                     |
| ------------------------------------- | ---------------------------------------- | ------------------------ | ------------------------------- |
| AiderDesk                             | `aider-desk`                             | `.aider-desk/skills/`    | `~/.aider-desk/skills/`         |
| Amp, Kimi Code CLI, Replit, Universal | `amp`, `kimi-cli`, `replit`, `universal` | `.agents/skills/`        | `~/.config/agents/skills/`      |
| Antigravity                           | `antigravity`                            | `.agents/skills/`        | `~/.gemini/antigravity/skills/` |
| Augment                               | `augment`                                | `.augment/skills/`       | `~/.augment/skills/`            |
| IBM Bob                               | `bob`                                    | `.bob/skills/`           | `~/.bob/skills/`                |
| Claude Code                           | `claude-code`                            | `.claude/skills/`        | `~/.claude/skills/`             |
| OpenClaw                              | `openclaw`                               | `skills/`                | `~/.openclaw/skills/`           |
| Cline, Dexto, Warp                    | `cline`, `dexto`, `warp`                 | `.agents/skills/`        | `~/.agents/skills/`             |
| CodeArts Agent                        | `codearts-agent`                         | `.codeartsdoer/skills/`  | `~/.codeartsdoer/skills/`       |
| CodeBuddy                             | `codebuddy`                              | `.codebuddy/skills/`     | `~/.codebuddy/skills/`          |
| Codemaker                             | `codemaker`                              | `.codemaker/skills/`     | `~/.codemaker/skills/`          |
| Code Studio                           | `codestudio`                             | `.codestudio/skills/`    | `~/.codestudio/skills/`         |
| Codex                                 | `codex`                                  | `.agents/skills/`        | `~/.codex/skills/`              |
| Command Code                          | `command-code`                           | `.commandcode/skills/`   | `~/.commandcode/skills/`        |
| Continue                              | `continue`                               | `.continue/skills/`      | `~/.continue/skills/`           |
| Cortex Code                           | `cortex`                                 | `.cortex/skills/`        | `~/.snowflake/cortex/skills/`   |
| Crush                                 | `crush`                                  | `.crush/skills/`         | `~/.config/crush/skills/`       |
| Cursor                                | `cursor`                                 | `.agents/skills/`        | `~/.cursor/skills/`             |
| Deep Agents                           | `deepagents`                             | `.agents/skills/`        | `~/.deepagents/agent/skills/`   |
| Devin for Terminal                    | `devin`                                  | `.devin/skills/`         | `~/.config/devin/skills/`       |
| Droid                                 | `droid`                                  | `.factory/skills/`       | `~/.factory/skills/`            |
| Firebender                            | `firebender`                             | `.agents/skills/`        | `~/.firebender/skills/`         |
| ForgeCode                             | `forgecode`                              | `.forge/skills/`         | `~/.forge/skills/`              |
| Gemini CLI                            | `gemini-cli`                             | `.agents/skills/`        | `~/.gemini/skills/`             |
| GitHub Copilot                        | `github-copilot`                         | `.agents/skills/`        | `~/.copilot/skills/`            |
| Goose                                 | `goose`                                  | `.goose/skills/`         | `~/.config/goose/skills/`       |
| Hermes Agent                          | `hermes-agent`                           | `.hermes/skills/`        | `~/.hermes/skills/`             |
| Junie                                 | `junie`                                  | `.junie/skills/`         | `~/.junie/skills/`              |
| iFlow CLI                             | `iflow-cli`                              | `.iflow/skills/`         | `~/.iflow/skills/`              |
| Kilo Code                             | `kilo`                                   | `.kilocode/skills/`      | `~/.kilocode/skills/`           |
| Kiro CLI                              | `kiro-cli`                               | `.kiro/skills/`          | `~/.kiro/skills/`               |
| Kode                                  | `kode`                                   | `.kode/skills/`          | `~/.kode/skills/`               |
| MCPJam                                | `mcpjam`                                 | `.mcpjam/skills/`        | `~/.mcpjam/skills/`             |
| Mistral Vibe                          | `mistral-vibe`                           | `.vibe/skills/`          | `~/.vibe/skills/`               |
| Mux                                   | `mux`                                    | `.mux/skills/`           | `~/.mux/skills/`                |
| OpenCode                              | `opencode`                               | `.agents/skills/`        | `~/.config/opencode/skills/`    |
| OpenHands                             | `openhands`                              | `.openhands/skills/`     | `~/.openhands/skills/`          |
| Pi                                    | `pi`                                     | `.pi/skills/`            | `~/.pi/agent/skills/`           |
| Qoder                                 | `qoder`                                  | `.qoder/skills/`         | `~/.qoder/skills/`              |
| Qwen Code                             | `qwen-code`                              | `.qwen/skills/`          | `~/.qwen/skills/`               |
| Rovo Dev                              | `rovodev`                                | `.rovodev/skills/`       | `~/.rovodev/skills/`            |
| Roo Code                              | `roo`                                    | `.roo/skills/`           | `~/.roo/skills/`                |
| Tabnine CLI                           | `tabnine-cli`                            | `.tabnine/agent/skills/` | `~/.tabnine/agent/skills/`      |
| Trae                                  | `trae`                                   | `.trae/skills/`          | `~/.trae/skills/`               |
| Trae CN                               | `trae-cn`                                | `.trae/skills/`          | `~/.trae-cn/skills/`            |
| Windsurf                              | `windsurf`                               | `.windsurf/skills/`      | `~/.codeium/windsurf/skills/`   |
| Zencoder                              | `zencoder`                               | `.zencoder/skills/`      | `~/.zencoder/skills/`           |
| Neovate                               | `neovate`                                | `.neovate/skills/`       | `~/.neovate/skills/`            |
| Pochi                                 | `pochi`                                  | `.pochi/skills/`         | `~/.pochi/skills/`              |
| AdaL                                  | `adal`                                   | `.adal/skills/`          | `~/.adal/skills/`               |

<!-- supported-agents:end -->

> [!NOTE]
> **Kiro CLI users:** The default agent automatically loads skills from `.kiro/skills/` and `~/.kiro/skills/` — no
> configuration needed. If you use a **custom agent**, add skills to its `resources` in `.kiro/agents/<agent>.json`:
>
> ```json
> {
>   "resources": ["skill://.kiro/skills/**/SKILL.md"]
> }
> ```

The CLI automatically detects which coding agents you have installed. If none are detected, you'll be prompted to select
which agents to install to.

## Creating Skills

Skills are directories containing a `SKILL.md` file with YAML frontmatter:

```markdown
---
name: my-skill
description: What this skill does and when to use it
---

# My Skill

Instructions for the agent to follow when this skill is activated.

## When to Use

Describe the scenarios where this skill should be used.

## Steps

1. First, do this
2. Then, do that
```

### Required Fields

- `name`: Unique identifier (lowercase, hyphens allowed)
- `description`: Brief explanation of what the skill does

### Optional Fields

- `metadata.internal`: Set to `true` to hide the skill from normal discovery. Internal skills are only visible and
  installable when `INSTALL_INTERNAL_SKILLS=1` is set. Useful for work-in-progress skills or skills meant only for
  internal tooling.

```markdown
---
name: my-internal-skill
description: An internal skill not shown by default
metadata:
  internal: true
---
```

### Skill Discovery

The CLI searches for skills in these locations within a repository. Each
skill container directory is walked one level deep for the common flat
layout (`skills/<name>/SKILL.md`) and one extra level deep for catalog
layouts (`skills/<category>/<name>/SKILL.md`). A `SKILL.md` discovered at
the shallower level shadows anything nested below it. Use `--full-depth`
to also discover `SKILL.md` files outside these container directories
(e.g. under `examples/` or `tests/`).

<!-- skill-discovery:start -->

- Root directory (if it contains `SKILL.md`)
- `skills/`
- `skills/.curated/`
- `skills/.experimental/`
- `skills/.system/`
- `.aider-desk/skills/`
- `.agents/skills/`
- `.augment/skills/`
- `.bob/skills/`
- `.claude/skills/`
- `.codeartsdoer/skills/`
- `.codebuddy/skills/`
- `.codemaker/skills/`
- `.codestudio/skills/`
- `.commandcode/skills/`
- `.continue/skills/`
- `.cortex/skills/`
- `.crush/skills/`
- `.devin/skills/`
- `.factory/skills/`
- `.forge/skills/`
- `.goose/skills/`
- `.hermes/skills/`
- `.junie/skills/`
- `.iflow/skills/`
- `.kilocode/skills/`
- `.kiro/skills/`
- `.kode/skills/`
- `.mcpjam/skills/`
- `.vibe/skills/`
- `.mux/skills/`
- `.openhands/skills/`
- `.pi/skills/`
- `.qoder/skills/`
- `.qwen/skills/`
- `.rovodev/skills/`
- `.roo/skills/`
- `.tabnine/agent/skills/`
- `.trae/skills/`
- `.windsurf/skills/`
- `.zencoder/skills/`
- `.neovate/skills/`
- `.pochi/skills/`
- `.adal/skills/`
<!-- skill-discovery:end -->

### Plugin Manifest Discovery

If `.claude-plugin/marketplace.json` or `.claude-plugin/plugin.json` exists, skills declared in those files are also discovered:

```json
// .claude-plugin/marketplace.json
{
  "metadata": { "pluginRoot": "./plugins" },
  "plugins": [
    {
      "name": "my-plugin",
      "source": "my-plugin",
      "skills": ["./skills/review", "./skills/test"]
    }
  ]
}
```

This enables compatibility with the [Claude Code plugin marketplace](https://code.claude.com/docs/en/plugin-marketplaces) ecosystem. Skill paths declared in a manifest are searched at their declared depth and are not subject to the depth-2 catalog walk described above.

If no skills are found in standard locations, a recursive search is performed.

## Compatibility

Skills are generally compatible across agents since they follow a
shared [Agent Skills specification](https://agentskills.io). However, some features may be agent-specific:

| Feature         | OpenCode | OpenHands | Claude Code | Cline | CodeBuddy | Codex | Command Code | Kiro CLI | Cursor | Antigravity | Roo Code | Github Copilot | Amp | OpenClaw | Neovate | Pi  | Qoder | Zencoder |
| --------------- | -------- | --------- | ----------- | ----- | --------- | ----- | ------------ | -------- | ------ | ----------- | -------- | -------------- | --- | -------- | ------- | --- | ----- | -------- |
| Basic skills    | Yes      | Yes       | Yes         | Yes   | Yes       | Yes   | Yes          | Yes      | Yes    | Yes         | Yes      | Yes            | Yes | Yes      | Yes     | Yes | Yes   | Yes      |
| `allowed-tools` | Yes      | Yes       | Yes         | Yes   | Yes       | Yes   | Yes          | No       | Yes    | Yes         | Yes      | Yes            | Yes | Yes      | Yes     | Yes | Yes   | No       |
| `context: fork` | No       | No        | Yes         | No    | No        | No    | No           | No       | No     | No          | No       | No             | No  | No       | No      | No  | No    | No       |
| Hooks           | No       | No        | Yes         | Yes   | No        | No    | No           | Yes      | No     | No          | No       | No             | No  | No       | No      | No  | No    | No       |

## Troubleshooting

### "No skills found"

Ensure the repository contains valid `SKILL.md` files with both `name` and `description` in the frontmatter.

### Skill not loading in agent

- Verify the skill was installed to the correct path
- Check the agent's documentation for skill loading requirements
- Ensure the `SKILL.md` frontmatter is valid YAML

### Permission errors

Ensure you have write access to the target directory.

## Environment Variables

| Variable                  | Description                                                                |
| ------------------------- | -------------------------------------------------------------------------- |
| `SKILLS_REQUIRE_CATALOG`         | Set to `1` to [require catalog approval](#require-catalog-approval). Off by default. |
| `SKILLS_API_URL`                 | Registry base URL without `/api`. Defaults to `https://skills.sh` outside catalog mode. Catalog mode requires an explicit HTTPS URL. |
| `SKILLS_CLI_NAME`                | Command shown in CLI hints. Defaults to `npx skills`. |
| `INSTALL_INTERNAL_SKILLS`        | Set to `1` or `true` to show and install skills marked as `internal: true`                                        |
| `DISABLE_TELEMETRY`              | Set to disable anonymous usage telemetry                                                                          |
| `DO_NOT_TRACK`                   | Alternative way to disable telemetry                                                                              |
| `SKILLS_TELEMETRY_URL`           | Override the telemetry endpoint (e.g. for self-hosted/internal install metrics)                                   |
| `SKILLS_TELEMETRY_ALLOW_PRIVATE` | Set to `1` to allow install/remove events from private/internal sources (only honored with a custom endpoint)     |

```bash
# Install internal skills
INSTALL_INTERNAL_SKILLS=1 npx @playlist-tech/enterprise-skills add your-org/your-skills-repo --list
```

## Telemetry

This CLI collects anonymous usage data to help improve the tool. No personal information is collected.

Telemetry is automatically disabled in CI environments.

## Related Links

- [Enterprise fork (this repo)](https://github.com/playlist-tech/enterprise-skills/tree/enterprise)
- [Upstream: vercel-labs/skills](https://github.com/vercel-labs/skills)
- [Agent Skills Specification](https://agentskills.io)
- [Skills Directory](https://skills.sh)
- [Amp Skills Documentation](https://ampcode.com/manual#agent-skills)
- [Antigravity Skills Documentation](https://antigravity.google/docs/skills)
- [Factory AI / Droid Skills Documentation](https://docs.factory.ai/cli/configuration/skills)
- [Claude Code Skills Documentation](https://code.claude.com/docs/en/skills)
- [OpenClaw Skills Documentation](https://docs.openclaw.ai/tools/skills)
- [Cline Skills Documentation](https://docs.cline.bot/features/skills)
- [CodeBuddy Skills Documentation](https://www.codebuddy.ai/docs/ide/Features/Skills)
- [Codex Skills Documentation](https://developers.openai.com/codex/skills)
- [Command Code Skills Documentation](https://commandcode.ai/docs/skills)
- [Crush Skills Documentation](https://github.com/charmbracelet/crush?tab=readme-ov-file#agent-skills)
- [Cursor Skills Documentation](https://cursor.com/docs/context/skills)
- [Firebender Skills Documentation](https://docs.firebender.com/multi-agent/skills)
- [Gemini CLI Skills Documentation](https://geminicli.com/docs/cli/skills/)
- [GitHub Copilot Agent Skills](https://docs.github.com/en/copilot/concepts/agents/about-agent-skills)
- [iFlow CLI Skills Documentation](https://platform.iflow.cn/en/cli/examples/skill)
- [Kimi Code CLI Skills Documentation](https://moonshotai.github.io/kimi-cli/en/customization/skills.html)
- [Kiro CLI Skills Documentation](https://kiro.dev/docs/cli/custom-agents/configuration-reference/#skill-resources)
- [Kode Skills Documentation](https://github.com/shareAI-lab/kode/blob/main/docs/skills.md)
- [OpenCode Skills Documentation](https://opencode.ai/docs/skills)
- [Qwen Code Skills Documentation](https://qwenlm.github.io/qwen-code-docs/en/users/features/skills/)
- [OpenHands Skills Documentation](https://docs.openhands.ai/modules/usage/how-to/using-skills)
- [Pi Skills Documentation](https://github.com/badlogic/pi-mono/blob/main/packages/coding-agent/docs/skills.md)
- [Qoder Skills Documentation](https://docs.qoder.com/cli/Skills)
- [Replit Skills Documentation](https://docs.replit.com/replitai/skills)
- [Roo Code Skills Documentation](https://docs.roocode.com/features/skills)
- [Trae Skills Documentation](https://docs.trae.ai/ide/skills)
- [Vercel Agent Skills Repository](https://github.com/vercel-labs/agent-skills)

## License

MIT
