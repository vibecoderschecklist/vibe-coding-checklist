// vibecoderschecklist.com: the local check of the vibe-coding-checklist skill. MIT licence.
// Reads the files git would commit. No network, no writes, and every key is masked before it is printed.

import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

var MIGRATION_FILE = /(?:^|\/)supabase\/(?:migrations|schemas)\/[^/]+\.sql$/i;
var name = (s) => s.replace(/"/g, "").slice(0, 63);
var IDENT = String.raw`(?:"[^"]{1,63}"|[A-Za-z_][\w$]{0,62})`;
var QNAME = String.raw`(?:(${IDENT})\s*\.\s*)?(${IDENT})`;
var inPublic = (schema) => !schema || name(schema).toLowerCase() === "public";
function statements(sql) {
  const out2 = [];
  let buf = "";
  let start = 0;
  let i = 0;
  const flush = (end) => {
    if (buf.trim()) out2.push({ sql: buf, at: start });
    buf = "";
    start = end;
  };
  while (i < sql.length) {
    const c = sql[i];
    const two = sql.slice(i, i + 2);
    if (two === "--") {
      const end = sql.indexOf("\n", i);
      const stop = end === -1 ? sql.length : end;
      buf += " ".repeat(stop - i);
      i = stop;
    } else if (two === "/*") {
      const end = sql.indexOf("*/", i + 2);
      const stop = end === -1 ? sql.length : end + 2;
      buf += sql.slice(i, stop).replace(/[^\n]/g, " ");
      i = stop;
    } else if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === c && sql[j + 1] === c) j += 2;
        else if (sql[j] === c) break;
        else j++;
      }
      buf += sql.slice(i, j + 1);
      i = j + 1;
    } else if (c === "$") {
      const tag = /^\$[A-Za-z_]?\w*\$/.exec(sql.slice(i, i + 64));
      if (tag) {
        const end = sql.indexOf(tag[0], i + tag[0].length);
        const stop = end === -1 ? sql.length : end + tag[0].length;
        buf += tag[0] + sql.slice(i + tag[0].length, stop - tag[0].length).replace(/[^\n]/g, " ") + (end === -1 ? "" : tag[0]);
        i = stop;
      } else {
        buf += c;
        i++;
      }
    } else if (c === ";") {
      i++;
      flush(i);
    } else {
      buf += c;
      i++;
    }
  }
  flush(i);
  return out2;
}
var CREATE_TABLE = new RegExp(String.raw`^\s*create\s+(?:(?:global\s+|local\s+)?(?:temp|temporary)\s+|unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?${QNAME}`, "i");
var TEMP_TABLE = /^\s*create\s+(?:global\s+|local\s+)?(?:temp|temporary)\s/i;
var ENABLE_RLS = new RegExp(String.raw`^\s*alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?${QNAME}[\s\S]*?\benable\s+row\s+level\s+security\b`, "i");
var CREATE_POLICY = new RegExp(String.raw`^\s*create\s+policy\s+(${IDENT})\s+on\s+${QNAME}([\s\S]*)$`, "i");
var CREATE_FUNCTION = new RegExp(String.raw`^\s*create\s+(?:or\s+replace\s+)?(?:function|procedure)\s+${QNAME}`, "i");
var INVOKER_ON = /\bsecurity_invoker\b(?!\s*=\s*'?(?:false|off|0|no)\b)/i;
var ALTER_VIEW = new RegExp(String.raw`^\s*alter\s+view\s+(?:if\s+exists\s+)?${QNAME}\s+set\s*\(`, "i");
var ALTER_FUNCTION = new RegExp(String.raw`^\s*alter\s+(?:function|procedure)\s+${QNAME}[\s\S]*?\bset\s+search_path\b`, "i");
var CREATE_VIEW = new RegExp(String.raw`^\s*create\s+(?:or\s+replace\s+)?(?:(?:temp|temporary)\s+)?(?:recursive\s+)?view\s+${QNAME}`, "i");
function policyParts(rest) {
  const cmd = (/\bfor\s+(all|select|insert|update|delete)\b/i.exec(rest)?.[1] || "all").toLowerCase();
  const to = /\bto\s+([\s\S]*?)(?=\busing\b|\bwith\s+check\b|$)/i.exec(rest)?.[1] || "";
  const roles = to.split(",").map((r) => name(r.trim()).toLowerCase()).filter(Boolean);
  const isTrue = /\busing\s*\(\s*\(?\s*true\s*\)?\s*\)|\bwith\s+check\s*\(\s*\(?\s*true\s*\)?\s*\)/i.test(rest);
  return { cmd, roles, isTrue };
}
function migrationFindings(files2) {
  const findings2 = [];
  const parsed = files2.map((f) => ({ ...f, stmts: statements(f.text) }));
  const enabled = /* @__PURE__ */ new Set();
  const invokerViews = /* @__PURE__ */ new Set();
  const pathFunctions = /* @__PURE__ */ new Set();
  for (const f of parsed) {
    for (const s of f.stmts) {
      const m = ENABLE_RLS.exec(s.sql);
      if (m && inPublic(m[1])) enabled.add(name(m[2]).toLowerCase());
      const v = ALTER_VIEW.exec(s.sql);
      if (v && INVOKER_ON.test(s.sql)) invokerViews.add(name(v[2]).toLowerCase());
      const fn = ALTER_FUNCTION.exec(s.sql);
      if (fn) pathFunctions.add(name(fn[2]).toLowerCase());
    }
  }
  for (const f of parsed) {
    for (const s of f.stmts) {
      const line = f.lineAt(s.at + (s.sql.length - s.sql.trimStart().length));
      const at = (rule, level, title, evidence, names = {}) => findings2.push({ rule, level, file: f.filename, line, title, evidence, ...names });
      const table = CREATE_TABLE.exec(s.sql);
      if (table && !TEMP_TABLE.test(s.sql) && inPublic(table[1]) && !/\bpartition\s+of\b/i.test(s.sql)) {
        const t = name(table[2]);
        if (!enabled.has(t.toLowerCase())) {
          at("rls_missing", "fix", `Table ${t} is created without row level security`, t, { table: t });
        }
        continue;
      }
      const policy = CREATE_POLICY.exec(s.sql);
      if (policy) {
        const { cmd, roles, isTrue } = policyParts(policy[4]);
        const p = name(policy[1]);
        const t = name(policy[3]);
        if (cmd !== "select" && isTrue) {
          at("policy_true", cmd === "insert" ? "worth" : "fix", `Policy "${p}" on ${t} lets every row be changed (${cmd} with true)`, `${p} on ${t}`, { policy: p, table: t, cmd });
        } else if (cmd !== "select" && roles.includes("anon")) {
          at("policy_anon_write", "worth", `Policy "${p}" on ${t} lets people who aren't signed in ${cmd === "all" ? "write" : cmd}`, `${p} on ${t}`, { policy: p, table: t, cmd });
        }
        continue;
      }
      const fn = CREATE_FUNCTION.exec(s.sql);
      if (fn) {
        const n = name(fn[2]);
        if (/\bsecurity\s+definer\b/i.test(s.sql) && !/\bset\s+search_path\b/i.test(s.sql) && !pathFunctions.has(n.toLowerCase())) {
          at("definer_path", "worth", `Function ${n} runs as its owner with no fixed search_path`, n, { fn: n });
        }
        continue;
      }
      const view = CREATE_VIEW.exec(s.sql);
      if (view && inPublic(view[1]) && !/^\s*create\s+(?:or\s+replace\s+)?(?:temp|temporary)\s/i.test(s.sql)) {
        const n = name(view[2]);
        if (!INVOKER_ON.test(s.sql) && !invokerViews.has(n.toLowerCase())) {
          at("view_invoker", "worth", `View ${n} skips the row level security of the tables it reads`, n, { view: n });
        }
      }
    }
  }
  return findings2;
}

var TAP_NEARBY = /api\.tap\.company|gosell|tap-sdks/i;
var GEMINI_NEARBY = /generativelanguage\.googleapis\.com|@google\/genai|GoogleGenAI|GoogleGenerativeAI/;
var SECRET_RULES = [
  { prefixes: ["sk_live_", "rk_live_"], re: /^[sr]k_live_[0-9A-Za-z]{20,}/, label: "Stripe secret key", near: [TAP_NEARBY, "Tap secret key"] },
  { prefixes: ["sk_test_", "rk_test_"], re: /^[sr]k_test_[0-9A-Za-z]{20,}/, label: "Stripe test secret key", near: [TAP_NEARBY, "Tap test secret key"], bucket: "test" },
  { prefixes: ["sk_org_"], re: /^sk_org_[0-9A-Za-z_]{20,}/, label: "Stripe organization key" },
  { prefixes: ["whsec_"], re: /^whsec_[0-9A-Za-z]{24,}/, label: "Stripe webhook signing secret" },
  { prefixes: ["sk_sbox_"], re: /^sk_sbox_[a-z2-7]{26}[a-z2-7*#$=]/, label: "Checkout.com sandbox secret key", bucket: "test" },
  { prefixes: ["sk-ant-"], re: /^sk-ant-[0-9A-Za-z_-]{30,}/, label: "Anthropic API key" },
  { prefixes: ["sk-proj-", "sk-svcacct-"], re: /^sk-(?:proj|svcacct)-[0-9A-Za-z_-]{30,}/, label: "OpenAI API key" },
  { prefixes: ["sk-or-v1-"], re: /^sk-or-v1-[0-9a-f]{40,}/, label: "OpenRouter API key" },
  { prefixes: ["sk-"], re: /^sk-[0-9A-Za-z]{40,}/, label: "AI provider API key" },
  { prefixes: ["AKIA", "ASIA"], re: /^(?:AKIA|ASIA)[0-9A-Z]{16}(?![0-9A-Za-z])/, label: "AWS access key" },
  { prefixes: ["ghp_", "gho_", "ghu_", "ghs_", "ghr_"], re: /^gh[pousr]_[0-9A-Za-z]{36,}/, label: "GitHub token" },
  { prefixes: ["github_pat_"], re: /^github_pat_[0-9A-Za-z_]{40,}/, label: "GitHub token" },
  { prefixes: ["sb_secret_"], re: /^sb_secret_[0-9A-Za-z_-]{20,}/, label: "Supabase secret key", bucket: "supabase" },
  { prefixes: ["gsk_"], re: /^gsk_[0-9A-Za-z]{40,}/, label: "Groq API key" },
  { prefixes: ["r8_"], re: /^r8_[0-9A-Za-z]{30,}/, label: "Replicate API token" },
  { prefixes: ["hf_"], re: /^hf_[0-9A-Za-z]{30,}/, label: "Hugging Face token" },
  { prefixes: ["xai-"], re: /^xai-[0-9A-Za-z]{60,}/, label: "xAI API key" },
  { prefixes: ["pplx-"], re: /^pplx-[0-9A-Za-z]{40,}/, label: "Perplexity API key" },
  { prefixes: ["re_"], re: /^re_[0-9A-Za-z]{8}_[0-9A-Za-z]{20,}/, label: "Resend API key" },
  { prefixes: ["xkeysib-"], re: /^xkeysib-[0-9a-f]{64}-[0-9A-Za-z]{16}/, label: "Brevo API key" },
  { prefixes: ["sk.eyJ"], re: /^sk\.eyJ[0-9A-Za-z_-]{20,}\.[0-9A-Za-z_-]{10,}/, label: "Mapbox secret token" },
  { prefixes: ["sntrys_"], re: /^sntrys_[0-9A-Za-z_=+/-]{40,}/, label: "Sentry auth token" },
  { prefixes: ["sntryu_"], re: /^sntryu_[0-9a-f]{64}/, label: "Sentry auth token" },
  { prefixes: ["SG."], re: /^SG\.[0-9A-Za-z_-]{16,}\.[0-9A-Za-z_-]{30,}/, label: "SendGrid API key" },
  { prefixes: ["xoxb-", "xoxp-", "xoxa-", "xoxr-", "xoxs-"], re: /^xox[abprs]-[0-9A-Za-z-]{20,}/, label: "Slack token" },
  { prefixes: ["-----BEGIN"], re: /^-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/, label: "Private key", anywhere: true },
  { prefixes: ["AIza"], re: /^AIza[0-9A-Za-z_-]{35}/, label: "Google API key", soft: true, near: [GEMINI_NEARBY, "Google API key next to Gemini calls", { soft: false }] }
];
var SHAPE_RULES = [
  { when: "sk_", re: /(?<![0-9A-Za-z_])sk_[a-z2-7]{26}[a-z2-7*#$=](?![0-9A-Za-z_])/g, label: "Checkout.com secret key" },
  { when: "sk_", re: /(?<![0-9A-Za-z_])sk_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![0-9A-Za-z])/g, label: "Checkout.com secret key" },
  { when: "sk_test_", re: /(?<![0-9A-Za-z_])sk_test_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![0-9A-Za-z])/g, label: "Checkout.com test secret key", bucket: "test" },
  { re: /(?<![0-9A-Za-z])S[A-Z0-9]{9}-[A-Z0-9]{10}-[A-Z0-9]{10}(?![0-9A-Za-z])/g, label: "PayTabs server key" },
  { when: "key_secret", re: /key_secret["']?\s*:\s*["'`]([0-9A-Za-z]{24})["'`]/g, label: "Razorpay key secret" },
  { when: "RAZORPAY_", re: /RAZORPAY_(?:KEY_)?SECRET["']?\s*[:=]\s*["'`]([0-9A-Za-z]{24})["'`]/g, label: "Razorpay key secret" },
  { when: "ivp_authkey", re: /ivp_authkey["']?\s*[:=]\s*["'`]([^"'`\s]{8,100})["'`]/g, label: "Telr auth key" },
  { when: "paypal.com/v1/oauth2/token", re: /client_secret["']?\s*[:=]\s*["'`]([0-9A-Za-z_.-]{40,100})["'`]/g, label: "PayPal client secret" },
  { when: "x-vercel-protection-bypass", re: /x-vercel-protection-bypass(?:["']?\s*[:=,]\s*["'`]|=)([0-9A-Za-z]{32})(?![0-9A-Za-z])/g, label: "Vercel protection bypass secret" },
  // N-Genius: a service-account key is base64 of "uuid:uuid", the same shape as its browser-safe Hosted Session key. Only a
  // file that also asks N-Genius for an access token, which needs the service-account key, counts.
  { when: "identity/auth/access-token", re: /["'`](?:Basic )?([A-Za-z0-9+/]{96,100}={0,2})["'`]/g, label: "N-Genius API key", test: isUuidPair }
];
function isUuidPair(b64) {
  try {
    return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(atob(b64));
  } catch {
    return false;
  }
}
function nearOf(rule, text) {
  if (rule.near && rule.near[0].test(text)) return { label: rule.near[1], overrides: rule.near[2] ?? {} };
  return { label: rule.label, overrides: {} };
}
function scanForSecrets(text, where, found) {
  const settings = publicSettings(text);
  const fromName = new Map(settings.map((e) => [e.value, e.name]));
  const keep = (rule, value, label = rule.label, overrides = {}) => {
    const soft = overrides.soft ?? rule.soft;
    const bucket = soft ? found.soft : { test: found.test, supabase: found.supabaseSecret }[rule.bucket] || found.hard;
    if (!bucket.has(value)) bucket.set(value, { label, masked: mask(value), where, from: fromName.get(value) || null });
  };
  for (const rule of SECRET_RULES) {
    let near = null;
    for (const prefix of rule.prefixes) {
      let i = text.indexOf(prefix);
      let hits2 = 0;
      let seen2 = 0;
      while (i !== -1 && hits2 < 400 && seen2 < 2e4) {
        seen2++;
        if (rule.anywhere || i === 0 || !isWordChar(text.charCodeAt(i - 1))) {
          hits2++;
          const m = rule.re.exec(text.slice(i, i + 220));
          if (m) {
            near ??= nearOf(rule, text);
            keep(rule, m[0], near.label, near.overrides);
          }
        }
        i = text.indexOf(prefix, i + prefix.length);
      }
    }
  }
  for (const rule of SHAPE_RULES) {
    if (rule.when && !text.includes(rule.when)) continue;
    let hits2 = 0;
    for (const m of text.matchAll(rule.re)) {
      if (++hits2 > 50) break;
      const value = m.slice(1).find(Boolean) || m[0];
      if (!rule.test || rule.test(value)) keep(rule, value);
    }
  }
  let j = text.indexOf("eyJ");
  let hits = 0;
  while (j !== -1 && hits < 300) {
    hits++;
    if (j === 0 || !isWordChar(text.charCodeAt(j - 1))) {
      const m = /^eyJ[0-9A-Za-z_-]{10,}\.eyJ[0-9A-Za-z_-]{10,}\.[0-9A-Za-z_-]{10,}/.exec(text.slice(j, j + 1500));
      if (m) {
        const claims = jwtClaims(m[0]);
        if (claims?.role === "service_role" && claims.iss === "supabase" && claims.ref) {
          if (!found.supabaseSecret.has(m[0])) found.supabaseSecret.set(m[0], { label: "Supabase service_role key", masked: mask(m[0]), where, from: fromName.get(m[0]) || null });
        } else if (claims?.role === "anon" || /supabase/.test(String(claims?.iss || ""))) {
          found.supabase = true;
        }
      }
    }
    j = text.indexOf("eyJ", j + 3);
  }
  if (text.includes(".supabase.co") || text.includes("sb_publishable_")) found.supabase = true;
  if (!found.supabaseRef) found.supabaseRef = /https:\/\/([a-z]{20})\.supabase\.co\b/.exec(text)?.[1] || null;
  if (text.includes("firebaseapp.com") || text.includes("firebaseio.com")) found.firebase = true;
  for (const e of settings) {
    if (!secretName(e.name) || placeholder(e.value) || /^https?:\/\//i.test(e.value) || PUBLIC_VALUE.test(e.value)) continue;
    if ([found.hard, found.soft, found.test, found.supabaseSecret].some((b) => b.has(e.value))) continue;
    if (!found.publicEnv.has(e.name)) found.publicEnv.set(e.name, { name: e.name, masked: mask(e.value), where });
  }
}
var PUBLIC_PREFIX = /^(?:VITE|NEXT_PUBLIC|REACT_APP|EXPO_PUBLIC|PUBLIC)_/;
var PUBLIC_VALUE = /^(?:pk_|pk\.|sb_publishable_|rzp_(?:live|test)_|phc_|eyJ)/;
function publicSettings(text) {
  if (!/(?:VITE|NEXT_PUBLIC|REACT_APP|EXPO_PUBLIC|PUBLIC)_/.test(text)) return [];
  const out2 = [];
  for (const m of text.matchAll(/(?<![0-9A-Za-z_])((?:VITE|NEXT_PUBLIC|REACT_APP|EXPO_PUBLIC|PUBLIC)_[A-Z0-9_]{2,60})["']?\s*:\s*(["'`])([^"'`\\\n]{1,300})\2/g)) {
    out2.push({ name: m[1], value: m[3] });
    if (out2.length >= 200) break;
  }
  return out2;
}
function secretName(name2) {
  const rest = name2.replace(PUBLIC_PREFIX, "");
  return /SECRET|PRIVATE|SERVICE_ROLE|PASSWORD|PASSWD/.test(rest) && !/PUBLIC|PUBLISHABLE|ANON|URL|SITE_KEY|CLIENT_ID|DSN|MEASUREMENT/.test(rest);
}
function placeholder(value) {
  return value.length < 8 || /your[-_ ]|change[-_ ]?me|replace[-_ ]?me|example|placeholder|^x+$|^\*+$|^<.*>$/i.test(value);
}
function jwtClaims(token) {
  try {
    const p = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(p.padEnd(Math.ceil(p.length / 4) * 4, "=")));
  } catch {
    return null;
  }
}
function mask(s) {
  return `${s.slice(0, Math.min(10, Math.ceil(s.length / 4)))}…`;
}
function isWordChar(c) {
  return c >= 48 && c <= 57 || c >= 65 && c <= 90 || c >= 97 && c <= 122 || c === 95;
}

var ENV_FILE = /^(?:\.env(?:\.[\w.-]+)?|\.dev\.vars(?:\.[\w-]+)?)$/;
var ENV_EXAMPLE = /(?:^|\.)(?:example|sample|template|tpl|dist|defaults|schema)(?:\.|$)/i;
var base = (filename) => filename.slice(filename.lastIndexOf("/") + 1);
function envFileFinding(file) {
  const b = base(file.filename);
  if (file.status === "removed" || !ENV_FILE.test(b) || ENV_EXAMPLE.test(b.replace(/^\.env|^\.dev\.vars/, ""))) return null;
  const local = /\.local$/.test(b) || b.startsWith(".dev.vars");
  return {
    rule: "env_file",
    level: local ? "fix" : "check",
    file: file.filename,
    line: null,
    title: local ? `${b} is committed; it holds local secrets` : `${b} is committed; check it holds no secrets`,
    evidence: b
  };
}
var PUBLIC_NAME = /(?<![0-9A-Za-z_])((?:VITE|NEXT_PUBLIC|REACT_APP|EXPO_PUBLIC|PUBLIC)_[A-Z0-9_]{2,60})(?![0-9A-Za-z_])/g;
function publicEnvFindings(filename, added) {
  const out2 = [];
  const seen2 = /* @__PURE__ */ new Set();
  for (const m of added.text.matchAll(PUBLIC_NAME)) {
    const n = m[1];
    if (seen2.has(n) || !PUBLIC_PREFIX.test(n) || !secretName(n)) continue;
    seen2.add(n);
    const prefix = n.match(PUBLIC_PREFIX)[0];
    out2.push({
      rule: "public_env_name",
      level: "fix",
      file: filename,
      line: added.lineAt(m.index),
      title: `${n} is a secret-sounding name, and ${prefix} puts its value in the browser`,
      evidence: n,
      name: n,
      prefix
    });
    if (out2.length >= 20) break;
  }
  return out2;
}
function secretFindings(filename, added) {
  const found = { hard: /* @__PURE__ */ new Map(), soft: /* @__PURE__ */ new Map(), test: /* @__PURE__ */ new Map(), supabaseSecret: /* @__PURE__ */ new Map(), publicEnv: /* @__PURE__ */ new Map(), webhooks: /* @__PURE__ */ new Map() };
  scanForSecrets(added.text, filename, found);
  const out2 = [];
  const push = (bucket, level) => {
    for (const [value, f] of bucket) {
      const what = bucket === found.test ? `${f.label} (a test key)` : f.label;
      out2.push({ rule: "secret_added", level, file: filename, line: added.lineAt(added.text.indexOf(value)), title: `${what} added`, evidence: f.masked, label: f.label, test: bucket === found.test });
    }
  };
  push(found.hard, "fix");
  push(found.supabaseSecret, "fix");
  push(found.soft, "worth");
  push(found.test, "worth");
  return out2;
}

var MAX_FILE = 1e6;
var MAX_FILES = 2e4;
var SKIP_DIR = /* @__PURE__ */ new Set(["node_modules", ".git", ".next", ".nuxt", ".svelte-kit", ".vercel", ".netlify", ".wrangler", ".turbo", "dist", "build", "out", "coverage", "vendor"]);
var SKIP_FILE = /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$|\.(?:png|jpe?g|gif|webp|avif|ico|svg|woff2?|ttf|otf|eot|mp[34]|mov|webm|wav|pdf|zip|gz|br|wasm|node|sqlite|db)$/i;
var SAMPLE = /(?:^|\/)(?:tests?|__tests__|__mocks__|e2e|fixtures?|mocks?|examples?|samples?|docs?)\/|\.(?:test|spec|stories)\.\w+$|\.(?:mdx?|txt|rst)$|(?:^|\/)\.env\.(?:example|sample|template)$/i;
var KEY_BODY = /-----BEGIN [A-Z ]*PRIVATE KEY-----(?:\\[nr]|[\s"'`+,])*[A-Za-z0-9+/=]{40}/;
var LEVELS = { fix: "Fix now", worth: "Worth fixing", check: "Check yourself" };
var args = process.argv.slice(2);
var root = resolve(args.find((a) => !a.startsWith("--")) || ".");
function listFiles() {
  const git2 = (...a) => execFileSync("git", ["-C", root, "ls-files", "-z", ...a], { encoding: "utf8", maxBuffer: 64e6, stdio: ["ignore", "pipe", "ignore"] }).split("\0").filter(Boolean);
  try {
    const tracked2 = git2("--cached");
    return { git: true, tracked: new Set(tracked2), files: [.../* @__PURE__ */ new Set([...tracked2, ...git2("--others", "--exclude-standard")])] };
  } catch {
    const files2 = [];
    const walk = (dir) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (files2.length >= MAX_FILES) return;
        if (e.isDirectory()) {
          if (!SKIP_DIR.has(e.name)) walk(join(dir, e.name));
        } else if (e.isFile() && !/^(?:\.env|\.dev\.vars)/.test(e.name)) files2.push(relative(root, join(dir, e.name)).split(sep).join("/"));
      }
    };
    walk(root);
    return { git: false, tracked: /* @__PURE__ */ new Set(), files: files2 };
  }
}
function lines(text) {
  const starts = [0];
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return (index) => {
    if (index < 0) return null;
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = lo + hi + 1 >> 1;
      if (starts[mid] <= index) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}
var { git, tracked, files } = listFiles();
var findings = [];
var migrations = [];
var seen = { read: 0, tooBig: 0, unreadable: 0, over: Math.max(0, files.length - MAX_FILES) };
var uses = /* @__PURE__ */ new Set();
for (const filename of files.slice(0, MAX_FILES).sort()) {
  if (SKIP_FILE.test(filename) || filename.split("/").some((p) => SKIP_DIR.has(p) && !tracked.has(filename))) continue;
  const env = git && envFileFinding({ filename, status: "added" });
  if (env) {
    const local = env.level === "fix";
    const state = tracked.has(filename) ? "is committed to git" : "isn’t in .gitignore, so the next commit would add it";
    findings.push({ ...env, title: `${filename} ${state}${local ? " (it’s meant for this computer only)" : "; check it holds no secrets"}` });
  }
  let text;
  try {
    const st = lstatSync(join(root, filename));
    if (!st.isFile()) continue;
    if (st.size > MAX_FILE) {
      seen.tooBig++;
      continue;
    }
    text = readFileSync(join(root, filename), "utf8");
  } catch {
    seen.unreadable++;
    continue;
  }
  if (text.includes("\0")) continue;
  seen.read++;
  const added = { text, lineAt: lines(text) };
  const sample = SAMPLE.test(filename);
  for (const f of secretFindings(filename, added)) {
    if (f.label === "Private key" && !KEY_BODY.test(text)) continue;
    findings.push({ ...f, level: sample ? "check" : f.level, title: `${f.label}${f.test ? " (a test key)" : ""} written in ${sample ? "a test, sample or docs file; check it’s made up" : "the code"}` });
  }
  if (!sample) findings.push(...publicEnvFindings(filename, added));
  if (MIGRATION_FILE.test(filename)) migrations.push({ filename, ...added });
  if (/(?:^|\/)package\.json$/.test(filename)) {
    for (const [re, name2] of [[/"@supabase\//, "Supabase"], [/"firebase(?:-admin)?"/, "Firebase"], [/"stripe"|"@stripe\//, "Stripe"]]) if (re.test(text)) uses.add(name2);
  }
  if (/(?:^|\/)(?:firestore|storage)\.rules$|(?:^|\/)database\.rules\.json$/.test(filename)) uses.add("Firebase");
}
if (migrations.length) uses.add("Supabase");
findings.push(...migrationFindings(migrations));
var order = { fix: 0, worth: 1, check: 2 };
var out = findings.map(({ rule, level, file, line, title, evidence }) => ({ rule, level: LEVELS[level], file, line, title, evidence, rank: order[level] })).sort((a, b) => a.rank - b.rank || a.file.localeCompare(b.file) || (a.line || 0) - (b.line || 0)).map(({ rank, ...f }) => f);
var clean = (s) => String(s).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "�");
if (args.includes("--json")) {
  console.log(JSON.stringify({ findings: out, filesRead: seen.read, skipped: seen, git, uses: [...uses], migrationFiles: migrations.length }, null, 2));
} else {
  console.log(`Read ${seen.read} files${git ? " (files git ignores were not opened)" : " (no git here, so .env files were not opened)"}.`);
  if (seen.tooBig) console.log(`${seen.tooBig} files over 1 MB were not read.`);
  if (seen.over) console.log(`${seen.over} files past the first ${MAX_FILES} were not read.`);
  if (seen.unreadable) console.log(`${seen.unreadable} files could not be read.`);
  console.log(`Uses: ${[...uses].join(", ") || "none of Supabase, Firebase or Stripe found"}. Supabase migration files: ${migrations.length}.`);
  if (!out.length) console.log("\nThe script found nothing. That is not proof the app is safe: go on to the parts it can’t read.");
  for (const f of out) console.log(`
[${f.level}] ${clean(f.title)}
  ${clean(f.file)}${f.line ? `:${f.line}` : ""}  ${clean(f.evidence)}  (${f.rule})`);
}
