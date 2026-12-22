# Vibe coding checklist

A free safety check for apps built with AI tools, to run before you launch. Tested in Claude Code.
It uses the open [Agent Skills](https://agentskills.io) format, so other tools can install it too.

It looks for:

- secret keys written in your code
- `.env` files that are in git, or about to be
- secret settings with a public prefix (`VITE_`, `NEXT_PUBLIC_`), which every visitor can read
- Supabase tables without row level security, and rules that let anyone change rows
- open Firebase rules
- users who can reach each other's data
- payments the browser confirms instead of your server

You get a short list in plain words: **Fix now**, **Worth fixing** and **Check yourself**. Then it fixes the ones you
pick, one at a time.

## Install

Any supported tool (needs Node.js):

```bash
npx skills add vibecoderschecklist/vibe-coding-checklist
```

Claude Code, as a plugin:

```
/plugin marketplace add vibecoderschecklist/vibe-coding-checklist
/plugin install vibecoderschecklist@vibecoderschecklist
```

## Try it

Open your project in your AI tool and ask, in your own words. For example:

- **"Is my app ready to launch?"** The whole check, and a short list of what to fix first.
- **"Did I leave any keys in my code?"** Where each key is, shortened, and how to replace it.
- **"Can users see each other's data?"** Your Supabase or Firebase rules, and whether your server checks who is asking.

## Your keys stay out of the chat

An AI tool that searches your code for keys puts them in the conversation, which goes to the company that runs the AI.
Here a small script does the searching and prints only the first few characters, like `sk_live_51…`.

The script runs on your computer. It reads the files git would commit, and never opens the ones git ignores, such as
`.env.local`. It changes nothing, uses no network and sends us nothing. It's one file:
[`check.mjs`](skills/vibe-coding-checklist/scripts/check.mjs).

Your AI tool still reads your code to check the rest, as it does when you build with it.

## What it can't tell you

It's a check, not a security audit, and it won't tell you your app is safe. It can't see changes made by hand in your
Supabase or Firebase dashboard, keys left in old commits, or known problems in the packages you use.

It also can't see your live site. For that, paste your address into
[vibecoderschecklist.com](https://vibecoderschecklist.com), our free check from the outside. No account needed.

## If something goes wrong

- **It says keys weren't checked.** The script needs [Node.js](https://nodejs.org) 18 or later. Install it and ask again.
- **It says there's no git here.** It still checks your code, but it won't open any `.env` file, because it can't tell
  which ones are private.
- **It flagged something that's fine**, or missed something: open an issue with the finding's name (such as
  `rls_missing`) and what it got wrong. Please don't paste real keys.
- **A security problem in the skill itself**, or anything private: email hello@vibecoderschecklist.com.

MIT licence. Vibecoderschecklist is independent, and not made by or connected to the companies named here.
