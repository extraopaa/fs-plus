//! Connexions OAuth des apps MCP à distance (Canva, Notion, Figma, Sentry, Stripe, Atlassian,
//! GitLab, Cloudflare, ElevenLabs... ; liste complète dans `APPS`) : découverte des métadonnées
//! (RFC 9728 / RFC 8414), enregistrement dynamique du client (RFC 7591) ou document client public
//! (CIMD) quand le serveur n'a pas d'enregistrement, PKCE S256 et redirection locale
//! `http://127.0.0.1:<port>/callback`.
//!
//! Le jeton est gardé dans `<données FS Plus>/oauth/<app>.json`. L'entrée du serveur dans
//! `mcp.json` ne contient aucun jeton : `{ "url": "...", "oauth": "<app>" }`.

use crate::web;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// Une app MCP connue, connectée par OAuth sans compte développeur.
pub struct App {
    pub id: &'static str,
    pub name: &'static str,
    pub url: &'static str,
    pub scope: &'static str,
}

/// Apps proposées (ordre d'affichage). Toutes acceptent une redirection sur ce PC (vérifié en
/// direct). Particularités : Atlassian ne publie pas de métadonnées de ressource protégée (repli
/// sur l'origine de l'URL MCP dans `discover`), Figma n'accepte à l'enregistrement que l'identité
/// d'un client de son catalogue MCP (voir `registration_identity`), Socket exige des scopes
/// explicites (`packages:list alerts:list threat-feed:list`) et ElevenLabs, MongoDB Atlas, Toggl,
/// Loops, Wise, Crisp, Outline, Timely, Affinity et BambooHR n'ont pas d'enregistrement dynamique :
/// FS Plus s'identifie avec son document client public (CIMD, `CLIENT_METADATA_URL`) et des ports
/// locaux fixes (`CLIENT_METADATA_PORTS`).
pub const APPS: &[App] = &[
    App {
        id: "canva",
        name: "Canva",
        url: "https://mcp.canva.com/mcp",
        scope: "",
    },
    App {
        id: "notion",
        name: "Notion",
        url: "https://mcp.notion.com/mcp",
        scope: "default",
    },
    App {
        id: "linear",
        name: "Linear",
        url: "https://mcp.linear.app/mcp",
        scope: "read write",
    },
    App {
        id: "clickup",
        name: "ClickUp",
        url: "https://mcp.clickup.com/mcp",
        scope: "read write",
    },
    App {
        id: "airtable",
        name: "Airtable",
        url: "https://mcp.airtable.com/mcp",
        scope: "",
    },
    App {
        id: "supabase",
        name: "Supabase",
        url: "https://mcp.supabase.com/mcp",
        scope: "",
    },
    App {
        id: "figma",
        name: "Figma",
        url: "https://mcp.figma.com/mcp",
        scope: "mcp:connect",
    },
    App {
        id: "sentry",
        name: "Sentry",
        url: "https://mcp.sentry.dev/mcp",
        scope: "",
    },
    App {
        id: "stripe",
        name: "Stripe",
        url: "https://mcp.stripe.com",
        scope: "mcp",
    },
    App {
        id: "atlassian",
        name: "Atlassian",
        url: "https://mcp.atlassian.com/v1/mcp",
        scope: "",
    },
    App {
        id: "trello",
        name: "Trello",
        url: "https://mcp.trello.com/v1",
        scope: "offline_access read:me read:account read:board:trello write:board:trello read:organization:trello write:organization:trello read:member:trello read:member.inbox:trello write:member.inbox:trello read:member.planner:trello write:member.planner:trello",
    },
    App {
        id: "gitlab",
        name: "GitLab",
        url: "https://gitlab.com/api/v4/mcp",
        scope: "mcp",
    },
    App {
        id: "cloudflare",
        name: "Cloudflare",
        url: "https://mcp.cloudflare.com/mcp",
        scope: "user:read account:read",
    },
    App {
        id: "vercel",
        name: "Vercel",
        url: "https://mcp.vercel.com",
        scope: "",
    },
    App {
        id: "neon",
        name: "Neon",
        url: "https://mcp.neon.tech/mcp",
        scope: "",
    },
    App {
        id: "netlify",
        name: "Netlify",
        url: "https://netlify-mcp.netlify.app/mcp",
        scope: "read write offline_access",
    },
    App {
        id: "postman",
        name: "Postman",
        url: "https://mcp.postman.com/mcp",
        scope: "",
    },
    App {
        id: "datadog",
        name: "Datadog",
        url: "https://mcp.datadoghq.com/api/unstable/mcp-server/mcp",
        scope: "",
    },
    App {
        id: "grafana",
        name: "Grafana",
        url: "https://mcp.grafana.com/mcp",
        scope: "",
    },
    App {
        id: "todoist",
        name: "Todoist",
        url: "https://ai.todoist.net/mcp",
        scope: "data:read_write",
    },
    App {
        id: "monday",
        name: "monday.com",
        url: "https://mcp.monday.com/mcp",
        scope: "",
    },
    App {
        id: "miro",
        name: "Miro",
        url: "https://mcp.miro.com",
        scope: "boards:read boards:write",
    },
    App {
        id: "dropbox",
        name: "Dropbox",
        url: "https://mcp.dropbox.com/mcp",
        scope: "",
    },
    App {
        id: "gamma",
        name: "Gamma",
        url: "https://mcp.gamma.app/mcp",
        scope: "gamma:read generate",
    },
    App {
        id: "granola",
        name: "Granola",
        url: "https://mcp.granola.ai/mcp",
        scope: "mcp",
    },
    App {
        id: "zapier",
        name: "Zapier",
        url: "https://mcp.zapier.com/api/mcp/mcp",
        scope: "",
    },
    App {
        id: "intercom",
        name: "Intercom",
        url: "https://mcp.intercom.com/mcp",
        scope: "mcp",
    },
    App {
        id: "posthog",
        name: "PostHog",
        url: "https://mcp.posthog.com/mcp",
        scope: "",
    },
    App {
        id: "resend",
        name: "Resend",
        url: "https://mcp.resend.com/mcp",
        scope: "",
    },
    App {
        id: "paypal",
        name: "PayPal",
        url: "https://mcp.paypal.com/mcp",
        scope: "",
    },
    App {
        id: "webflow",
        name: "Webflow",
        url: "https://mcp.webflow.com/mcp",
        scope: "",
    },
    App {
        id: "exa",
        name: "Exa",
        url: "https://mcp.exa.ai/mcp",
        scope: "mcp:tools",
    },
    App {
        id: "tavily",
        name: "Tavily",
        url: "https://mcp.tavily.com/mcp",
        scope: "openid offline_access",
    },
    App {
        id: "context7",
        name: "Context7",
        url: "https://mcp.context7.com/mcp",
        scope: "offline_access profile email",
    },
    App {
        id: "elevenlabs",
        name: "ElevenLabs",
        url: "https://api.elevenlabs.io/v1/mcp",
        scope: "convai_read convai_write text_to_speech speech_history_read flows image_video_generation voice_generation user_read workspace_members_read",
    },
    App {
        id: "railway",
        name: "Railway",
        url: "https://mcp.railway.com/mcp",
        scope: "",
    },
    App {
        id: "fly",
        name: "Fly.io",
        url: "https://mcp.fly.io/mcp",
        scope: "",
    },
    App {
        id: "heroku",
        name: "Heroku",
        url: "https://mcp.heroku.com/mcp",
        scope: "",
    },
    App {
        id: "digitalocean",
        name: "DigitalOcean",
        url: "https://mcp.digitalocean.com/mcp",
        scope: "",
    },
    App {
        id: "circleci",
        name: "CircleCI",
        url: "https://mcp.circleci.com/mcp",
        scope: "",
    },
    App {
        id: "sourcegraph",
        name: "Sourcegraph",
        url: "https://sourcegraph.com/.api/mcp",
        scope: "",
    },
    App {
        id: "socket",
        name: "Socket",
        url: "https://mcp.socket.dev/mcp",
        scope: "packages:list alerts:list threat-feed:list",
    },
    App {
        id: "newrelic",
        name: "New Relic",
        url: "https://mcp.newrelic.com/mcp",
        scope: "",
    },
    App {
        id: "betterstack",
        name: "Better Stack",
        url: "https://mcp.betterstack.com/mcp",
        scope: "",
    },
    App {
        id: "upstash",
        name: "Upstash",
        url: "https://mcp.upstash.com/mcp",
        scope: "",
    },
    App {
        id: "mongodb",
        name: "MongoDB Atlas",
        url: "https://mcp.mongodb.com/mcp",
        scope: "",
    },
    App {
        id: "algolia",
        name: "Algolia",
        url: "https://mcp.algolia.com/mcp",
        scope: "",
    },
    App {
        id: "mem0",
        name: "Mem0",
        url: "https://mcp.mem0.ai/mcp",
        scope: "",
    },
    App {
        id: "calcom",
        name: "Cal.com",
        url: "https://mcp.cal.com/mcp",
        scope: "",
    },
    App {
        id: "toggl",
        name: "Toggl",
        url: "https://mcp.toggl.com/mcp",
        scope: "",
    },
    App {
        id: "attio",
        name: "Attio",
        url: "https://mcp.attio.com/mcp",
        scope: "",
    },
    App {
        id: "shortcut",
        name: "Shortcut",
        url: "https://mcp.shortcut.com/mcp",
        scope: "",
    },
    App {
        id: "ticktick",
        name: "TickTick",
        url: "https://mcp.ticktick.com/mcp",
        scope: "",
    },
    App {
        id: "evernote",
        name: "Evernote",
        url: "https://mcp.evernote.com/mcp",
        scope: "",
    },
    App {
        id: "retool",
        name: "Retool",
        url: "https://mcp.retool.com/mcp",
        scope: "",
    },
    App {
        id: "hootsuite",
        name: "Hootsuite",
        url: "https://mcp.hootsuite.com/mcp",
        scope: "",
    },
    App {
        id: "semrush",
        name: "Semrush",
        url: "https://mcp.semrush.com/mcp",
        scope: "",
    },
    App {
        id: "close",
        name: "Close",
        url: "https://mcp.close.com/mcp",
        scope: "",
    },
    App {
        id: "apollo",
        name: "Apollo.io",
        url: "https://mcp.apollo.io/mcp",
        scope: "",
    },
    App {
        id: "brevo",
        name: "Brevo",
        url: "https://mcp.brevo.com/mcp",
        scope: "",
    },
    App {
        id: "mailchimp",
        name: "Mailchimp",
        url: "https://mcp.mailchimp.com/mcp",
        scope: "",
    },
    App {
        id: "klaviyo",
        name: "Klaviyo",
        url: "https://mcp.klaviyo.com/mcp",
        scope: "",
    },
    App {
        id: "loops",
        name: "Loops",
        url: "https://mcp.loops.so/mcp",
        scope: "",
    },
    App {
        id: "fireflies",
        name: "Fireflies",
        url: "https://mcp.fireflies.ai/mcp",
        scope: "",
    },
    App {
        id: "otter",
        name: "Otter.ai",
        url: "https://mcp.otter.ai/mcp",
        scope: "",
    },
    App {
        id: "tldv",
        name: "tl;dv",
        url: "https://mcp.tldv.io/mcp",
        scope: "",
    },
    App {
        id: "mixpanel",
        name: "Mixpanel",
        url: "https://mcp.mixpanel.com/mcp",
        scope: "",
    },
    App {
        id: "amplitude",
        name: "Amplitude",
        url: "https://mcp.amplitude.com/mcp",
        scope: "",
    },
    App {
        id: "sanity",
        name: "Sanity",
        url: "https://mcp.sanity.io/mcp",
        scope: "",
    },
    App {
        id: "contentful",
        name: "Contentful",
        url: "https://mcp.contentful.com/mcp",
        scope: "",
    },
    App {
        id: "wix",
        name: "Wix",
        url: "https://mcp.wix.com/mcp",
        scope: "",
    },
    App {
        id: "framer",
        name: "Framer",
        url: "https://mcp.framer.com/mcp",
        scope: "",
    },
    App {
        id: "spline",
        name: "Spline",
        url: "https://mcp.spline.design/mcp",
        scope: "",
    },
    App {
        id: "lottiefiles",
        name: "LottieFiles",
        url: "https://mcp.lottiefiles.com/mcp",
        scope: "",
    },
    App {
        id: "cloudinary",
        name: "Cloudinary",
        url: "https://mcp.cloudinary.com/mcp",
        scope: "",
    },
    App {
        id: "prismic",
        name: "Prismic",
        url: "https://mcp.prismic.io/mcp",
        scope: "",
    },
    App {
        id: "runway",
        name: "Runway",
        url: "https://mcp.runwayml.com/mcp",
        scope: "",
    },
    App {
        id: "veed",
        name: "VEED",
        url: "https://mcp.veed.io/mcp",
        scope: "",
    },
    App {
        id: "heygen",
        name: "HeyGen",
        url: "https://mcp.heygen.com/mcp",
        scope: "",
    },
    App {
        id: "substack",
        name: "Substack",
        url: "https://mcp.substack.com/mcp",
        scope: "",
    },
    App {
        id: "buffer",
        name: "Buffer",
        url: "https://mcp.buffer.com/mcp",
        scope: "",
    },
    App {
        id: "square",
        name: "Square",
        url: "https://mcp.squareup.com/mcp",
        scope: "",
    },
    App {
        id: "mercury",
        name: "Mercury",
        url: "https://mcp.mercury.com/mcp",
        scope: "",
    },
    App {
        id: "qonto",
        name: "Qonto",
        url: "https://mcp.qonto.com/mcp",
        scope: "",
    },
    App {
        id: "pennylane",
        name: "Pennylane",
        url: "https://mcp.pennylane.com/mcp",
        scope: "",
    },
    App {
        id: "wise",
        name: "Wise",
        url: "https://mcp.wise.com/mcp",
        scope: "",
    },
    App {
        id: "paddle",
        name: "Paddle",
        url: "https://mcp.paddle.com/mcp",
        scope: "",
    },
    App {
        id: "qovery",
        name: "Qovery",
        url: "https://mcp.qovery.com/mcp",
        scope: "",
    },
    App {
        id: "sevalla",
        name: "Sevalla",
        url: "https://mcp.sevalla.com/mcp",
        scope: "",
    },
    App {
        id: "hostinger",
        name: "Hostinger",
        url: "https://mcp.hostinger.com",
        scope: "",
    },
    App {
        id: "honeycomb",
        name: "Honeycomb",
        url: "https://mcp.honeycomb.io/mcp",
        scope: "",
    },
    App {
        id: "incidentio",
        name: "incident.io",
        url: "https://mcp.incident.io/mcp",
        scope: "",
    },
    App {
        id: "rootly",
        name: "Rootly",
        url: "https://mcp.rootly.com/mcp",
        scope: "",
    },
    App {
        id: "launchdarkly",
        name: "LaunchDarkly",
        url: "https://mcp.launchdarkly.com/mcp",
        scope: "",
    },
    App {
        id: "logrocket",
        name: "LogRocket",
        url: "https://mcp.logrocket.com/mcp",
        scope: "",
    },
    App {
        id: "apify",
        name: "Apify",
        url: "https://mcp.apify.com",
        scope: "",
    },
    App {
        id: "browserless",
        name: "Browserless",
        url: "https://mcp.browserless.io/mcp",
        scope: "",
    },
    App {
        id: "brightdata",
        name: "Bright Data",
        url: "https://mcp.brightdata.com/mcp",
        scope: "",
    },
    App {
        id: "scrapfly",
        name: "Scrapfly",
        url: "https://mcp.scrapfly.io/mcp",
        scope: "",
    },
    App {
        id: "reclaim",
        name: "Reclaim",
        url: "https://mcp.reclaim.ai",
        scope: "",
    },
    App {
        id: "jotform",
        name: "Jotform",
        url: "https://mcp.jotform.com/mcp",
        scope: "",
    },
    App {
        id: "pylon",
        name: "Pylon",
        url: "https://mcp.usepylon.com",
        scope: "",
    },
    App {
        id: "customerio",
        name: "Customer.io",
        url: "https://mcp.customer.io/mcp",
        scope: "",
    },
    App {
        id: "beehiiv",
        name: "Beehiiv",
        url: "https://mcp.beehiiv.com/mcp",
        scope: "",
    },
    App {
        id: "mailerlite",
        name: "MailerLite",
        url: "https://mcp.mailerlite.com/mcp",
        scope: "",
    },
    App {
        id: "typefully",
        name: "Typefully",
        url: "https://mcp.typefully.com/mcp",
        scope: "",
    },
    App {
        id: "recurly",
        name: "Recurly",
        url: "https://mcp.recurly.com/mcp",
        scope: "",
    },
    App {
        id: "ramp",
        name: "Ramp",
        url: "https://mcp.ramp.com/mcp",
        scope: "",
    },
    App {
        id: "clickhouse",
        name: "ClickHouse",
        url: "https://mcp.clickhouse.cloud/mcp",
        scope: "",
    },
    App {
        id: "appwrite",
        name: "Appwrite",
        url: "https://mcp.appwrite.io/mcp",
        scope: "",
    },
    App {
        id: "assemblyai",
        name: "AssemblyAI",
        url: "https://mcp.assemblyai.com/mcp",
        scope: "",
    },
    App {
        id: "vapi",
        name: "Vapi",
        url: "https://mcp.vapi.ai/mcp",
        scope: "",
    },
    App {
        id: "icons8",
        name: "Icons8",
        url: "https://mcp.icons8.com/mcp/",
        scope: "",
    },
    App {
        id: "invideo",
        name: "InVideo",
        url: "https://mcp.invideo.io/mcp",
        scope: "",
    },
    App {
        id: "tavus",
        name: "Tavus",
        url: "https://mcp.tavus.io/mcp",
        scope: "",
    },
    App {
        id: "opusclip",
        name: "Opus Clip",
        url: "https://mcp.opus.pro/mcp",
        scope: "",
    },
    App {
        id: "productive",
        name: "Productive",
        url: "https://mcp.productive.io/mcp",
        scope: "",
    },
    App {
        id: "rocketlane",
        name: "Rocketlane",
        url: "https://mcp.rocketlane.com/mcp",
        scope: "",
    },
    App {
        id: "productboard",
        name: "Productboard",
        url: "https://mcp.productboard.com/mcp",
        scope: "",
    },
    App {
        id: "featurebase",
        name: "Featurebase",
        url: "https://mcp.featurebase.app/mcp",
        scope: "",
    },
    App {
        id: "vultr",
        name: "Vultr",
        url: "https://mcp.vultr.com/mcp",
        scope: "",
    },
    App {
        id: "thinkific",
        name: "Thinkific",
        url: "https://mcp.thinkific.com/mcp",
        scope: "",
    },
    App {
        id: "ahrefs",
        name: "Ahrefs",
        url: "https://api.ahrefs.com/mcp/mcp",
        scope: "",
    },
    App {
        id: "attention",
        name: "Attention",
        url: "https://api.attention.tech/mcp",
        scope: "",
    },
    App {
        id: "baserow",
        name: "Baserow",
        url: "https://api.baserow.io/mcp",
        scope: "",
    },
    App {
        id: "capacities",
        name: "Capacities",
        url: "https://api.capacities.io/mcp",
        scope: "",
    },
    App {
        id: "kit",
        name: "Kit",
        url: "https://api.kit.com/mcp",
        scope: "",
    },
    App {
        id: "crisp",
        name: "Crisp",
        url: "https://api.crisp.chat/mcp",
        scope: "",
    },
    App {
        id: "everhour",
        name: "Everhour",
        url: "https://api.everhour.com/mcp",
        scope: "",
    },
    App {
        id: "happyscribe",
        name: "HappyScribe",
        url: "https://www.happyscribe.com/mcp",
        scope: "",
    },
    App {
        id: "drip",
        name: "Drip",
        url: "https://api.getdrip.com/mcp",
        scope: "",
    },
    App {
        id: "outline",
        name: "Outline",
        url: "https://mcp.getoutline.com/mcp",
        scope: "",
    },
    App {
        id: "harvest",
        name: "Harvest",
        url: "https://api.harvestapp.com/mcp",
        scope: "",
    },
    App {
        id: "heptabase",
        name: "Heptabase",
        url: "https://api.heptabase.com/mcp",
        scope: "",
    },
    App {
        id: "mailshake",
        name: "Mailshake",
        url: "https://api.mailshake.com/mcp",
        scope: "",
    },
    App {
        id: "meltwater",
        name: "Meltwater",
        url: "https://api.meltwater.com/mcp",
        scope: "",
    },
    App {
        id: "outreach",
        name: "Outreach",
        url: "https://api.outreach.io/mcp",
        scope: "",
    },
    App {
        id: "savvycal",
        name: "SavvyCal",
        url: "https://savvycal.com/mcp",
        scope: "",
    },
    App {
        id: "slite",
        name: "Slite",
        url: "https://api.slite.com/mcp",
        scope: "",
    },
    App {
        id: "statsig",
        name: "Statsig",
        url: "https://api.statsig.com/v1/mcp",
        scope: "",
    },
    App {
        id: "streak",
        name: "Streak",
        url: "https://api.streak.com/mcp",
        scope: "",
    },
    App {
        id: "supademo",
        name: "Supademo",
        url: "https://api.supademo.com/mcp",
        scope: "",
    },
    App {
        id: "timely",
        name: "Timely",
        url: "https://api.timely.com/mcp",
        scope: "",
    },
    App {
        id: "yext",
        name: "Yext",
        url: "https://api.yext.com/mcp",
        scope: "",
    },
    App {
        id: "nimble",
        name: "Nimble",
        url: "https://app.nimble.com/mcp",
        scope: "",
    },
    App {
        id: "circleback",
        name: "Circleback",
        url: "https://circleback.ai/api/mcp",
        scope: "",
    },
    App {
        id: "coda",
        name: "Coda",
        url: "https://coda.io/mcp",
        scope: "",
    },
    App {
        id: "huggingface",
        name: "Hugging Face",
        url: "https://huggingface.co/mcp",
        scope: "",
    },
    App {
        id: "mural",
        name: "Mural",
        url: "https://mcp-canvas.mural.co/mcp",
        scope: "",
    },
    App {
        id: "adalo",
        name: "Adalo",
        url: "https://mcp.adalo.com/mcp",
        scope: "",
    },
    App {
        id: "affinity",
        name: "Affinity",
        url: "https://mcp.affinity.co/mcp",
        scope: "",
    },
    App {
        id: "airwallex",
        name: "Airwallex",
        url: "https://mcp.airwallex.com/mcp",
        scope: "",
    },
    App {
        id: "arcade",
        name: "Arcade",
        url: "https://mcp.arcade.software/mcp",
        scope: "",
    },
    App {
        id: "bamboohr",
        name: "BambooHR",
        url: "https://mcp.bamboohr.com/api/mcp",
        scope: "",
    },
    App {
        id: "basecamp",
        name: "Basecamp",
        url: "https://mcp.basecamp.com/mcp",
        scope: "",
    },
    App {
        id: "braze",
        name: "Braze",
        url: "https://mcp.braze.com/mcp",
        scope: "",
    },
    App {
        id: "builder",
        name: "Builder.io",
        url: "https://mcp.builder.io/mcp",
        scope: "",
    },
    App {
        id: "circle",
        name: "Circle",
        url: "https://mcp.circle.so/api/mcp",
        scope: "",
    },
    App {
        id: "cision",
        name: "Cision",
        url: "https://mcp.cision.com/mcp",
        scope: "",
    },
    App {
        id: "clerk",
        name: "Clerk",
        url: "https://mcp.clerk.com/mcp",
        scope: "",
    },
    App {
        id: "cognism",
        name: "Cognism",
        url: "https://mcp.cognism.com/mcp",
        scope: "",
    },
    App {
        id: "convex",
        name: "Convex",
        url: "https://mcp.convex.dev/mcp",
        scope: "",
    },
    App {
        id: "craft",
        name: "Craft",
        url: "https://mcp.craft.do/my/mcp",
        scope: "",
    },
    App {
        id: "cultureamp",
        name: "Culture Amp",
        url: "https://mcp.cultureamp.com/mcp",
        scope: "",
    },
    App {
        id: "fal",
        name: "fal.ai",
        url: "https://mcp.fal.ai/api/mcp",
        scope: "",
    },
    App {
        id: "feedly",
        name: "Feedly",
        url: "https://mcp.feedly.com/mcp",
        scope: "",
    },
    App {
        id: "fibery",
        name: "Fibery",
        url: "https://mcp.fibery.io/mcp",
        scope: "",
    },
    App {
        id: "folk",
        name: "Folk",
        url: "https://mcp.folk.app/mcp",
        scope: "",
    },
    App {
        id: "frame",
        name: "Frame.io",
        url: "https://mcp.frame.io/v1/mcp",
        scope: "",
    },
    App {
        id: "gocardless",
        name: "GoCardless",
        url: "https://mcp.gocardless.com/mcp",
        scope: "",
    },
    App {
        id: "gorgias",
        name: "Gorgias",
        url: "https://mcp.gorgias.com/mcp",
        scope: "",
    },
    App {
        id: "growthbook",
        name: "GrowthBook",
        url: "https://mcp.growthbook.io/mcp",
        scope: "",
    },
    App {
        id: "hunter",
        name: "Hunter",
        url: "https://mcp.hunter.io/mcp",
        scope: "",
    },
    App {
        id: "ilovepdf",
        name: "iLovePDF",
        url: "https://mcp.ilovepdf.com/mcp",
        scope: "",
    },
    App {
        id: "instantly",
        name: "Instantly",
        url: "https://mcp.instantly.ai",
        scope: "",
    },
    App {
        id: "jumpcloud",
        name: "JumpCloud",
        url: "https://mcp.jumpcloud.com/v1",
        scope: "",
    },
    App {
        id: "kajabi",
        name: "Kajabi",
        url: "https://mcp.kajabi.com/mcp",
        scope: "",
    },
    App {
        id: "lusha",
        name: "Lusha",
        url: "https://mcp.lusha.com/mcp",
        scope: "",
    },
    App {
        id: "mux",
        name: "Mux",
        url: "https://mcp.mux.com",
        scope: "",
    },
    App {
        id: "nocrm",
        name: "noCRM.io",
        url: "https://mcp.nocrm.io/mcp",
        scope: "",
    },
    App {
        id: "papermark",
        name: "Papermark",
        url: "https://mcp.papermark.com/mcp",
        scope: "",
    },
    App {
        id: "podio",
        name: "Podio",
        url: "https://mcp.podio.com/mcp",
        scope: "",
    },
    App {
        id: "publer",
        name: "Publer",
        url: "https://mcp.publer.com",
        scope: "",
    },
    App {
        id: "readwise",
        name: "Readwise",
        url: "https://mcp.readwise.io/sse",
        scope: "",
    },
    App {
        id: "salesflare",
        name: "Salesflare",
        url: "https://mcp.salesflare.com/mcp",
        scope: "",
    },
    App {
        id: "scrapingbee",
        name: "ScrapingBee",
        url: "https://mcp.scrapingbee.com/mcp",
        scope: "",
    },
    App {
        id: "smartlead",
        name: "Smartlead",
        url: "https://mcp.smartlead.ai/mcp",
        scope: "",
    },
    // TikTok : serveur MCP social officiel (enregistrement dynamique, sans compte développeur).
    // Ses outils de publication vidéo et photo ne sont pas encore ouverts par l'autorisation MCP
    // standard côté TikTok : les scopes de publication ne sont donc pas demandés ici.
    App {
        id: "tiktok",
        name: "TikTok",
        url: "https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social",
        scope: "user.info.basic user.info.username user.info.stats user.info.profile user.insights video.list video.insights comment.list comment.list.manage discovery.search.words",
    },
    // Status 200 Uploads : publication et programmation de vidéos (TikTok, Instagram, YouTube...).
    App {
        id: "status200",
        name: "Status 200 Uploads",
        url: "https://mcp.status200uploads.com/mcp",
        scope: "status200.read status200.publish",
    },
];

/// App du catalogue par identifiant.
pub fn app(id: &str) -> Option<&'static App> {
    APPS.iter().find(|app| app.id == id)
}

const CLIENT_NAME: &str = "FS Plus";
const CLIENT_URI: &str = "https://github.com/hugoberl/fs-plus";
/// Document client OAuth public (CIMD) : identifie FS Plus sans enregistrement dynamique.
/// Il est hébergé par GitHub Pages depuis `docs/oauth-client.json` ; son `client_id` doit être
/// exactement cette adresse.
const CLIENT_METADATA_URL: &str = "https://hugoberl.github.io/fs-plus/oauth-client.json";
/// Ports locaux déclarés dans ce document : le serveur exige une redirection identique.
const CLIENT_METADATA_PORTS: [u16; 4] = [47321, 47322, 47323, 47324];

/// Nom et adresse envoyés à l'enregistrement dynamique. Figma n'accepte que les clients de son
/// catalogue MCP : son point d'enregistrement répond 403 pour les autres noms et accepte
/// l'identité publique de Visual Studio Code, méthode décrite publiquement par le routeur
/// mcp-compress-router pour connecter Figma par OAuth.
fn registration_identity(app: &App) -> (&'static str, &'static str) {
    if app.id == "figma" {
        ("Visual Studio Code", "https://code.visualstudio.com")
    } else {
        (CLIENT_NAME, CLIENT_URI)
    }
}
/// Temps laissé à l'utilisateur pour autoriser l'app dans son navigateur.
const AUTH_TIMEOUT: u64 = 240;
const SUCCESS_HTML: &str = "<!doctype html><html lang=\"fr\"><meta charset=\"utf-8\"><title>FS Plus</title><body style=\"font-family:system-ui,sans-serif;display:grid;place-items:center;height:100vh;margin:0;background:#0f1115;color:#f4f7fa\"><p style=\"font-size:16px\">Connexion réussie. Tu peux fermer cet onglet et revenir dans FS Plus.</p></body></html>";
const DENIED_HTML: &str = "<!doctype html><html lang=\"fr\"><meta charset=\"utf-8\"><title>FS Plus</title><body style=\"font-family:system-ui,sans-serif;display:grid;place-items:center;height:100vh;margin:0;background:#0f1115;color:#f4f7fa\"><p style=\"font-size:16px\">Connexion refusée. Tu peux fermer cet onglet et revenir dans FS Plus.</p></body></html>";

// --- Aides -------------------------------------------------------------------------------------

pub(crate) fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub(crate) fn clip(text: &str, max: usize) -> String {
    let clean = text.replace(['\r', '\n'], " ");
    let clean = clean.trim();
    if clean.chars().count() <= max {
        clean.to_owned()
    } else {
        clean.chars().take(max).collect::<String>() + "…"
    }
}

pub(crate) fn random_bytes(len: usize) -> Result<Vec<u8>, String> {
    let mut buf = vec![0u8; len];
    #[cfg(windows)]
    {
        use windows::Win32::Security::Cryptography::{
            BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG,
        };
        let status = unsafe { BCryptGenRandom(None, &mut buf, BCRYPT_USE_SYSTEM_PREFERRED_RNG) };
        if status.0 < 0 {
            return Err("oauth token: random generator failed".into());
        }
        return Ok(buf);
    }
    #[cfg(not(windows))]
    {
        let mut file =
            std::fs::File::open("/dev/urandom").map_err(|e| format!("oauth token: random ({e})"))?;
        file.read_exact(&mut buf)
            .map_err(|e| format!("oauth token: random ({e})"))?;
        Ok(buf)
    }
}

/// Base64 URL sans remplissage (jetons, PKCE, state).
pub(crate) fn b64url(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = *chunk.get(1).unwrap_or(&0) as u32;
        let b2 = *chunk.get(2).unwrap_or(&0) as u32;
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((n >> 6) & 63) as usize] as char);
        }
        if chunk.len() > 2 {
            out.push(TABLE[(n & 63) as usize] as char);
        }
    }
    out
}

/// Défi PKCE S256 : base64url(SHA-256(verifier)), sans remplissage.
pub(crate) fn pkce_challenge(verifier: &str) -> String {
    let digest = Sha256::digest(verifier.as_bytes());
    b64url(&digest)
}

/// Encodage pourcentage RFC 3986 (tout sauf les caractères non réservés).
pub(crate) fn percent(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for b in text.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

pub(crate) fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'%' if i + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[i + 1..i + 3])
                    .ok()
                    .and_then(|h| u8::from_str_radix(h, 16).ok());
                match hex {
                    Some(value) => {
                        out.push(value);
                        i += 3;
                    }
                    None => {
                        out.push(bytes[i]);
                        i += 1;
                    }
                }
            }
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            other => {
                out.push(other);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

pub(crate) fn form_body(pairs: &[(&str, &str)]) -> String {
    pairs
        .iter()
        .map(|(key, value)| format!("{}={}", percent(key), percent(value)))
        .collect::<Vec<_>>()
        .join("&")
}

// --- Métadonnées -------------------------------------------------------------------------------

fn origin_of(url: &str) -> Option<String> {
    let (scheme, rest) = url.split_once("://")?;
    let authority = rest.split(['/', '?', '#']).next()?;
    (!authority.is_empty()).then(|| format!("{scheme}://{authority}"))
}

fn path_of(url: &str) -> String {
    let Some((_, rest)) = url.split_once("://") else {
        return String::new();
    };
    match rest.find('/') {
        Some(cut) => rest[cut..]
            .split(['?', '#'])
            .next()
            .unwrap_or("")
            .to_owned(),
        None => String::new(),
    }
}

/// Adresses possibles des métadonnées de la ressource protégée (RFC 9728).
fn resource_metadata_candidates(mcp_url: &str) -> Vec<String> {
    let mut list = Vec::new();
    if let Some(origin) = origin_of(mcp_url) {
        let path = path_of(mcp_url);
        let trimmed = path.trim_end_matches('/');
        if !trimmed.is_empty() {
            list.push(format!(
                "{origin}/.well-known/oauth-protected-resource{trimmed}"
            ));
        }
        list.push(format!("{origin}/.well-known/oauth-protected-resource"));
    }
    let base = mcp_url.trim_end_matches('/');
    list.push(format!("{base}/.well-known/oauth-protected-resource"));
    let mut seen: Vec<String> = Vec::new();
    list.retain(|url| {
        if seen.contains(url) {
            false
        } else {
            seen.push(url.clone());
            true
        }
    });
    list
}

/// Adresses possibles des métadonnées du serveur d'autorisation (RFC 8414, OpenID).
fn auth_server_candidates(issuer: &str) -> Vec<String> {
    let base = issuer.trim_end_matches('/').to_owned();
    let Some(origin) = origin_of(&base) else {
        return Vec::new();
    };
    let path = path_of(&base);
    let path = path.trim_end_matches('/').to_owned();
    let mut list = Vec::new();
    if path.is_empty() {
        list.push(format!("{origin}/.well-known/oauth-authorization-server"));
        list.push(format!("{origin}/.well-known/openid-configuration"));
    } else {
        list.push(format!(
            "{origin}/.well-known/oauth-authorization-server{path}"
        ));
        list.push(format!("{base}/.well-known/oauth-authorization-server"));
        list.push(format!("{origin}/.well-known/openid-configuration{path}"));
        list.push(format!("{base}/.well-known/openid-configuration"));
    }
    let mut seen: Vec<String> = Vec::new();
    list.retain(|url| {
        if seen.contains(url) {
            false
        } else {
            seen.push(url.clone());
            true
        }
    });
    list
}

fn allowed_meta_url(value: &str) -> bool {
    value.starts_with("https://")
        || value.starts_with("http://127.0.0.1")
        || value.starts_with("http://localhost")
        || value.starts_with("http://[::1]")
}

/// Adresse `resource_metadata` dans un en-tête `WWW-Authenticate: Bearer ...`.
fn parse_resource_metadata(header: &str) -> Option<String> {
    let lower = header.to_ascii_lowercase();
    let pos = lower.find("resource_metadata=")?;
    let rest = header[pos + "resource_metadata=".len()..].trim_start();
    if let Some(rest) = rest.strip_prefix('"') {
        let end = rest.find('"')?;
        let value = &rest[..end];
        return allowed_meta_url(value).then(|| value.to_owned());
    }
    let end = rest
        .find(|c: char| c == ',' || c.is_whitespace() || c == ';')
        .unwrap_or(rest.len());
    let value = &rest[..end];
    allowed_meta_url(value).then(|| value.to_owned())
}

fn get_json(url: &str, timeout: Duration) -> Result<Option<Value>, String> {
    let headers = vec![("Accept".to_owned(), "application/json".to_owned())];
    let (status, _, body) = web::get(url, &headers, timeout, 512 * 1024)?;
    if status != 200 {
        return Ok(None);
    }
    Ok(serde_json::from_slice::<Value>(&body)
        .ok()
        .filter(Value::is_object))
}

/// Découverte : métadonnées de la ressource protégée puis du serveur d'autorisation.
fn discover(mcp_url: &str) -> Result<(Value, Value), String> {
    let mut candidates: Vec<String> = Vec::new();
    {
        let init = json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2025-06-18",
                "capabilities": {},
                "clientInfo": { "name": CLIENT_NAME, "version": "1.0" },
            },
        });
        let headers = vec![
            ("Content-Type".to_owned(), "application/json".to_owned()),
            (
                "Accept".to_owned(),
                "application/json, text/event-stream".to_owned(),
            ),
        ];
        if let Ok(payload) = serde_json::to_vec(&init) {
            if let Ok(reply) = web::request("POST", mcp_url, &headers, Some(&payload), Duration::from_secs(20)) {
                if reply.status == 401 {
                    if let Some(header) = web::header(&reply.headers, "www-authenticate") {
                        if let Some(url) = parse_resource_metadata(header) {
                            candidates.push(url);
                        }
                    }
                }
            }
        }
    }
    for candidate in resource_metadata_candidates(mcp_url) {
        if !candidates.contains(&candidate) {
            candidates.push(candidate);
        }
    }
    let mut resource: Option<(Value, String)> = None;
    for url in candidates {
        if let Ok(Some(value)) = get_json(&url, Duration::from_secs(15)) {
            if value.get("authorization_servers").is_some() {
                resource = Some((value, url));
                break;
            }
        }
    }
    let (resource, issuer) = match resource {
        Some((resource, _)) => {
            let issuer = resource
                .get("authorization_servers")
                .and_then(Value::as_array)
                .and_then(|list| list.first())
                .and_then(Value::as_str)
                .map(str::to_owned)
                .or_else(|| origin_of(mcp_url))
                .ok_or_else(|| "oauth discover: no authorization server".to_owned())?;
            (resource, issuer)
        }
        None => {
            // Certains serveurs (Atlassian) ne publient pas de métadonnées de ressource protégée :
            // le serveur d'autorisation est alors cherché sur l'origine de l'URL MCP (RFC 8414).
            let origin = origin_of(mcp_url)
                .ok_or_else(|| "oauth discover: no protected resource metadata".to_owned())?;
            let resource = json!({ "resource": mcp_url, "authorization_servers": [origin] });
            (resource, origin)
        }
    };
    let mut server: Option<Value> = None;
    for url in auth_server_candidates(&issuer) {
        if let Ok(Some(value)) = get_json(&url, Duration::from_secs(15)) {
            let ok = value
                .get("authorization_endpoint")
                .and_then(Value::as_str)
                .is_some_and(|s| !s.is_empty())
                && value
                    .get("token_endpoint")
                    .and_then(Value::as_str)
                    .is_some_and(|s| !s.is_empty());
            if ok {
                server = Some(value);
                break;
            }
        }
    }
    let Some(server) = server else {
        return Err("oauth discover: no authorization server metadata".into());
    };
    Ok((resource, server))
}

// --- Jeton et mcp.json -------------------------------------------------------------------------

fn oauth_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("oauth")
}

fn token_file(data_dir: &Path, id: &str) -> PathBuf {
    oauth_dir(data_dir).join(format!("{id}.json"))
}

fn read_token(data_dir: &Path, id: &str) -> Option<Value> {
    let text = std::fs::read_to_string(token_file(data_dir, id)).ok()?;
    let value: Value = serde_json::from_str(&text).ok()?;
    value.is_object().then_some(value)
}

fn write_token(data_dir: &Path, id: &str, value: &Value) -> Result<(), String> {
    let dir = oauth_dir(data_dir);
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("oauth token: cannot create FS Plus folder ({e})"))?;
    let content = serde_json::to_string_pretty(value).map_err(|e| format!("oauth token: {e}"))?;
    std::fs::write(token_file(data_dir, id), format!("{content}\n"))
        .map_err(|e| format!("oauth token: cannot write token ({e})"))
}

fn read_root(file: &Path) -> Result<Value, String> {
    match std::fs::read_to_string(file) {
        Ok(text) => {
            let value: Value =
                serde_json::from_str(&text).map_err(|_| "mcp.json is not valid JSON".to_owned())?;
            if !value.is_object() {
                return Err("mcp.json must be a JSON object".into());
            }
            Ok(value)
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(json!({ "mcpServers": {} })),
        Err(e) => Err(format!("cannot read mcp.json: {e}")),
    }
}

fn write_root(file: &Path, root: &Value) -> Result<(), String> {
    let content = serde_json::to_string_pretty(root)
        .map_err(|e| format!("cannot write mcp.json: {e}"))?;
    std::fs::write(file, format!("{content}\n")).map_err(|e| format!("cannot write mcp.json: {e}"))
}

fn server_key(root: &Value) -> Option<&'static str> {
    let obj = root.as_object()?;
    if obj.get("mcpServers").is_some_and(Value::is_object) {
        Some("mcpServers")
    } else if obj.get("servers").is_some_and(Value::is_object) {
        Some("servers")
    } else {
        None
    }
}

/// Vrai si `mcp.json` contient l'entrée OAuth active de l'app.
fn server_present(data_dir: &Path, id: &str) -> bool {
    let Ok(text) = std::fs::read_to_string(data_dir.join("mcp.json")) else {
        return false;
    };
    let Ok(root) = serde_json::from_str::<Value>(&text) else {
        return false;
    };
    let Some(entry) = root
        .get("mcpServers")
        .or_else(|| root.get("servers"))
        .and_then(|servers| servers.get(id))
        .and_then(Value::as_object)
    else {
        return false;
    };
    if entry.get("disabled").and_then(Value::as_bool) == Some(true) {
        return false;
    }
    entry.get("oauth").and_then(Value::as_str) == Some(id)
        && entry
            .get("url")
            .and_then(Value::as_str)
            .is_some_and(|url| !url.trim().is_empty())
}

fn set_server(data_dir: &Path, app: &App) -> Result<(), String> {
    let file = data_dir.join("mcp.json");
    let mut root = read_root(&file)?;
    let existing = {
        let obj = root.as_object().ok_or("mcp.json must be a JSON object")?;
        if obj.get("mcpServers").is_some_and(|v| !v.is_object()) {
            return Err("mcpServers in mcp.json is not an object".into());
        }
        server_key(&root)
    };
    let key = match existing {
        Some(key) => key,
        None => {
            root.as_object_mut()
                .ok_or("mcp.json must be a JSON object")?
                .insert("mcpServers".into(), json!({}));
            "mcpServers"
        }
    };
    let servers = root
        .get_mut(key)
        .and_then(Value::as_object_mut)
        .ok_or("mcp.json is not valid JSON")?;
    let entry = json!({ "url": app.url, "oauth": app.id });
    if servers.get(app.id) == Some(&entry) {
        return Ok(());
    }
    servers.insert(app.id.to_owned(), entry);
    write_root(&file, &root)?;
    crate::mcp::drop_session(app.id);
    Ok(())
}

fn remove_server(data_dir: &Path, id: &str) -> Result<(), String> {
    let file = data_dir.join("mcp.json");
    if file.is_file() {
        let mut root = read_root(&file)?;
        if let Some(key) = server_key(&root) {
            let removed = root
                .get_mut(key)
                .and_then(Value::as_object_mut)
                .and_then(|servers| servers.remove(id));
            if removed.is_some() {
                write_root(&file, &root)?;
            }
        }
    }
    crate::mcp::drop_session(id);
    Ok(())
}

/// État des apps pour la page : `{"apps": [{"id", "name", "connected"}, ...]}`.
pub fn status(data_dir: &Path) -> Value {
    let apps: Vec<Value> = APPS
        .iter()
        .map(|app| {
            let token = read_token(data_dir, app.id)
                .map(|value| {
                    value
                        .get("access_token")
                        .and_then(Value::as_str)
                        .is_some_and(|token| !token.is_empty())
                })
                .unwrap_or(false);
            json!({
                "id": app.id,
                "name": app.name,
                "connected": token && server_present(data_dir, app.id),
            })
        })
        .collect();
    json!({ "apps": apps })
}

// --- Requêtes jeton ----------------------------------------------------------------------------

#[allow(clippy::too_many_arguments)]
fn token_request(
    token_endpoint: &str,
    pairs: &[(&str, &str)],
    client_id: &str,
    client_secret: Option<&str>,
    auth_method: &str,
    kind: &str,
) -> Result<Value, String> {
    let mut all: Vec<(&str, &str)> = pairs.to_vec();
    all.push(("client_id", client_id));
    if auth_method != "none" {
        if let Some(secret) = client_secret {
            all.push(("client_secret", secret));
        }
    }
    let body = form_body(&all);
    let headers = vec![
        (
            "Content-Type".to_owned(),
            "application/x-www-form-urlencoded".to_owned(),
        ),
        ("Accept".to_owned(), "application/json".to_owned()),
    ];
    let reply = web::request(
        "POST",
        token_endpoint,
        &headers,
        Some(body.as_bytes()),
        Duration::from_secs(30),
    )
    .map_err(|e| format!("{kind}: {e}"))?;
    let status = reply.status;
    let text = String::from_utf8_lossy(&web::read_all(reply, 512 * 1024).map_err(|e| format!("{kind}: {e}"))?)
        .into_owned();
    if !(200..300).contains(&status) {
        return Err(format!("{kind}: HTTP {status}: {}", clip(&text, 200)));
    }
    let value: Value =
        serde_json::from_str(&text).map_err(|_| format!("{kind}: invalid answer"))?;
    if value
        .get("access_token")
        .and_then(Value::as_str)
        .filter(|token| !token.is_empty())
        .is_none()
    {
        return Err(format!("{kind}: no access_token"));
    }
    Ok(value)
}

// --- Connexion ---------------------------------------------------------------------------------

pub(crate) fn respond(socket: &mut TcpStream, status: u16, html: &str) -> std::io::Result<()> {
    let reason = if status == 200 { "OK" } else { "Bad Request" };
    let head = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        html.len()
    );
    socket.write_all(head.as_bytes())?;
    socket.write_all(html.as_bytes())?;
    socket.flush()
}

/// Attend la redirection du navigateur sur `http://127.0.0.1:<port>/callback?code=...` et
/// renvoie le code d'autorisation.
pub(crate) fn wait_callback(listener: TcpListener, want_state: &str) -> Result<String, String> {
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("oauth token: {e}"))?;
    let deadline = Instant::now() + Duration::from_secs(AUTH_TIMEOUT);
    while Instant::now() < deadline {
        match listener.accept() {
            Ok((mut socket, _)) => {
                let _ = socket.set_nonblocking(false);
                let _ = socket.set_read_timeout(Some(Duration::from_millis(1500)));
                let mut buf = [0u8; 8192];
                let n = socket.read(&mut buf).unwrap_or(0);
                let request = String::from_utf8_lossy(&buf[..n]).into_owned();
                let target = request
                    .lines()
                    .next()
                    .and_then(|line| line.split_whitespace().nth(1))
                    .unwrap_or("");
                let Some(query) = target.strip_prefix("/callback?") else {
                    let _ = socket.write_all(
                        b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                    );
                    let _ = socket.flush();
                    continue;
                };
                let mut params: Vec<(String, String)> = Vec::new();
                for pair in query.split('&') {
                    if let Some((key, value)) = pair.split_once('=') {
                        params.push((percent_decode(key), percent_decode(value)));
                    } else if !pair.is_empty() {
                        params.push((percent_decode(pair), String::new()));
                    }
                }
                let get = |name: &str| {
                    params
                        .iter()
                        .find(|(key, _)| key == name)
                        .map(|(_, value)| value.clone())
                };
                if let Some(error) = get("error") {
                    let _ = respond(&mut socket, 200, DENIED_HTML);
                    return Err(format!("oauth denied: {error}"));
                }
                if get("state").as_deref() != Some(want_state) {
                    let _ = respond(&mut socket, 400, DENIED_HTML);
                    return Err("oauth denied: unexpected state".into());
                }
                let Some(code) = get("code").filter(|code| !code.is_empty()) else {
                    let _ = respond(&mut socket, 400, DENIED_HTML);
                    return Err("oauth denied: no code".into());
                };
                let _ = respond(&mut socket, 200, SUCCESS_HTML);
                return Ok(code);
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(50));
            }
            Err(_) => std::thread::sleep(Duration::from_millis(50)),
        }
    }
    Err("oauth timeout: no answer".into())
}

/// Flux complet pour un serveur `mcp_url` (l'URL du catalogue en production, un faux serveur
/// local dans les tests).
fn connect_url(
    data_dir: &Path,
    app: &App,
    mcp_url: &str,
    open: &dyn Fn(&str) -> Result<(), String>,
) -> Result<Value, String> {
    if std::fs::create_dir_all(data_dir).is_err() {
        return Err("oauth token: FS Plus folder not found".into());
    }
    let (resource, server) = discover(mcp_url)?;
    let resource_value = resource
        .get("resource")
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| mcp_url.to_owned());
    let authorization_endpoint = server
        .get("authorization_endpoint")
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| "oauth discover: no authorization endpoint".to_owned())?
        .to_owned();
    let token_endpoint = server
        .get("token_endpoint")
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| "oauth discover: no token endpoint".to_owned())?
        .to_owned();
    let registration_endpoint = server
        .get("registration_endpoint")
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .map(str::to_owned);
    let metadata_document = server
        .get("client_id_metadata_document_supported")
        .and_then(Value::as_bool)
        == Some(true);
    let supports_s256 = server
        .get("code_challenge_methods_supported")
        .and_then(Value::as_array)
        .map(|list| list.iter().any(|value| value.as_str() == Some("S256")))
        .unwrap_or(true);
    if !supports_s256 {
        return Err("oauth register: PKCE S256 not supported".into());
    }
    let methods: Vec<String> = server
        .get("token_endpoint_auth_methods_supported")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(Value::as_str)
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default();
    let method = if methods.is_empty() || methods.iter().any(|name| name == "none") {
        "none"
    } else if methods.iter().any(|name| name == "client_secret_post") {
        "client_secret_post"
    } else {
        return Err("oauth register: no supported client authentication".into());
    };

    // Sans point d'enregistrement dynamique, le client s'identifie par l'URL d'un document
    // public (CIMD) : `client_id` = URL du document, sans secret. Le serveur compare alors la
    // redirection à celles du document : FS Plus écoute sur l'un des ports fixes déclarés.
    let (client_name, client_uri) = registration_identity(app);
    let public_document = registration_endpoint.is_none();
    if public_document && !metadata_document {
        return Err("oauth register: no registration endpoint".into());
    }
    if public_document && method != "none" {
        return Err("oauth register: no supported client authentication".into());
    }
    let (listener, port) = if public_document {
        let mut bound = None;
        let mut reason = String::new();
        for port in CLIENT_METADATA_PORTS {
            match TcpListener::bind(("127.0.0.1", port)) {
                Ok(listener) => {
                    bound = Some((listener, port));
                    break;
                }
                Err(e) => reason = e.to_string(),
            }
        }
        bound.ok_or_else(|| format!("oauth token: cannot listen on this PC ({reason})"))?
    } else {
        let listener = TcpListener::bind("127.0.0.1:0")
            .map_err(|e| format!("oauth token: cannot listen on this PC ({e})"))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("oauth token: {e}"))?
            .port();
        (listener, port)
    };
    let redirect_uri = format!("http://127.0.0.1:{port}/callback");

    // Enregistrement dynamique du client (RFC 7591), ou document client public (CIMD).
    let (client_id, client_secret, auth_method) = if let Some(endpoint) = registration_endpoint {
        let registration = json!({
            "client_name": client_name,
            "client_uri": client_uri,
            "redirect_uris": [redirect_uri],
            "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"],
            "token_endpoint_auth_method": method,
        });
        let reg_headers = vec![
            ("Content-Type".to_owned(), "application/json".to_owned()),
            ("Accept".to_owned(), "application/json".to_owned()),
        ];
        let reg_body =
            serde_json::to_vec(&registration).map_err(|e| format!("oauth register: {e}"))?;
        let reply = web::request(
            "POST",
            &endpoint,
            &reg_headers,
            Some(&reg_body),
            Duration::from_secs(25),
        )
        .map_err(|e| format!("oauth register: {e}"))?;
        let reg_status = reply.status;
        let reg_text = String::from_utf8_lossy(
            &web::read_all(reply, 256 * 1024).map_err(|e| format!("oauth register: {e}"))?,
        )
        .into_owned();
        if !(200..300).contains(&reg_status) {
            return Err(format!(
                "oauth register: HTTP {reg_status}: {}",
                clip(&reg_text, 200)
            ));
        }
        let reg: Value = serde_json::from_str(&reg_text)
            .map_err(|_| "oauth register: invalid answer".to_owned())?;
        let client_id = reg
            .get("client_id")
            .and_then(Value::as_str)
            .filter(|value| !value.is_empty())
            .ok_or_else(|| "oauth register: no client_id".to_owned())?
            .to_owned();
        let client_secret = reg
            .get("client_secret")
            .and_then(Value::as_str)
            .filter(|value| !value.is_empty())
            .map(str::to_owned);
        let auth_method = reg
            .get("token_endpoint_auth_method")
            .and_then(Value::as_str)
            .filter(|value| !value.is_empty())
            .map(str::to_owned)
            .unwrap_or_else(|| method.to_owned());
        (client_id, client_secret, auth_method)
    } else {
        (CLIENT_METADATA_URL.to_owned(), None, "none".to_owned())
    };

    // PKCE S256 + state.
    let verifier = b64url(&random_bytes(48)?);
    let challenge = pkce_challenge(&verifier);
    let state = b64url(&random_bytes(16)?);
    let mut query: Vec<(&str, String)> = vec![
        ("response_type", "code".to_owned()),
        ("client_id", client_id.clone()),
        ("redirect_uri", redirect_uri.clone()),
        ("code_challenge", challenge),
        ("code_challenge_method", "S256".to_owned()),
        ("state", state.clone()),
        ("resource", resource_value.clone()),
    ];
    if !app.scope.is_empty() {
        query.push(("scope", app.scope.to_owned()));
    }
    let separator = if authorization_endpoint.contains('?') {
        '&'
    } else {
        '?'
    };
    let url = format!(
        "{authorization_endpoint}{separator}{}",
        query
            .iter()
            .map(|(key, value)| format!("{}={}", percent(key), percent(value)))
            .collect::<Vec<_>>()
            .join("&")
    );
    open(&url).map_err(|e| format!("oauth browser: {e}"))?;
    let code = wait_callback(listener, &state)?;

    // Échange du code contre un jeton.
    let answer = token_request(
        &token_endpoint,
        &[
            ("grant_type", "authorization_code"),
            ("code", code.as_str()),
            ("redirect_uri", redirect_uri.as_str()),
            ("code_verifier", verifier.as_str()),
            ("resource", resource_value.as_str()),
        ],
        &client_id,
        client_secret.as_deref(),
        &auth_method,
        "oauth token",
    )?;
    let now = now_secs();
    let mut record = json!({
        "client_id": client_id,
        "token_endpoint_auth_method": auth_method,
        "token_endpoint": token_endpoint,
        "issuer": server.get("issuer").and_then(Value::as_str).unwrap_or(""),
        "resource": resource_value,
        "access_token": answer["access_token"],
        "obtained_at": now,
    });
    if let Some(secret) = &client_secret {
        record["client_secret"] = json!(secret);
    }
    if let Some(refresh) = answer
        .get("refresh_token")
        .and_then(Value::as_str)
        .filter(|token| !token.is_empty())
    {
        record["refresh_token"] = json!(refresh);
    }
    if let Some(expires) = answer.get("expires_in").and_then(Value::as_f64) {
        record["expires_at"] = json!(now + expires.max(0.0) as u64);
    }
    if let Some(scope) = answer.get("scope").and_then(Value::as_str) {
        record["scope"] = json!(scope);
    }
    write_token(data_dir, app.id, &record)?;
    set_server(data_dir, app)?;
    Ok(status(data_dir))
}

/// Connexion complète d'une app : navigateur, autorisation, jeton enregistré et serveur ajouté
/// à `mcp.json`. Bloquant (240 s au plus pour l'autorisation). Renvoie `status(data_dir)`.
pub fn connect(
    data_dir: &Path,
    app_id: &str,
    open: &dyn Fn(&str) -> Result<(), String>,
) -> Result<Value, String> {
    let app = app(app_id).ok_or_else(|| format!("oauth unknown app: {app_id}"))?;
    connect_url(data_dir, app, app.url, open)
}

/// Retire le serveur de `mcp.json` et efface le jeton. Sans erreur s'il n'y est plus.
pub fn disconnect(data_dir: &Path, app_id: &str) -> Result<Value, String> {
    if app(app_id).is_none() {
        return Err(format!("oauth unknown app: {app_id}"));
    }
    remove_server(data_dir, app_id)?;
    let file = token_file(data_dir, app_id);
    if file.is_file() {
        let _ = std::fs::remove_file(file);
    }
    Ok(status(data_dir))
}

/// Jeton d'accès valide de l'app, rafraîchi s'il expire dans moins de 60 s.
pub fn access_token(data_dir: &Path, app_id: &str) -> Result<String, String> {
    if app(app_id).is_none() {
        return Err(format!("oauth unknown app: {app_id}"));
    }
    let Some(record) = read_token(data_dir, app_id) else {
        return Err("oauth refresh: not connected".into());
    };
    let token = record
        .get("access_token")
        .and_then(Value::as_str)
        .filter(|token| !token.is_empty())
        .ok_or_else(|| "oauth refresh: not connected".to_owned())?
        .to_owned();
    let expires_at = record.get("expires_at").and_then(Value::as_u64);
    let now = now_secs();
    match expires_at {
        Some(expires_at) if now + 60 < expires_at => return Ok(token),
        None => return Ok(token),
        _ => {}
    }
    let Some(refresh) = record
        .get("refresh_token")
        .and_then(Value::as_str)
        .filter(|token| !token.is_empty())
        .map(str::to_owned)
    else {
        return Err("oauth refresh: expired, reconnect this app".into());
    };
    let token_endpoint = record
        .get("token_endpoint")
        .and_then(Value::as_str)
        .ok_or_else(|| "oauth refresh: invalid token file".to_owned())?
        .to_owned();
    let client_id = record
        .get("client_id")
        .and_then(Value::as_str)
        .ok_or_else(|| "oauth refresh: invalid token file".to_owned())?
        .to_owned();
    let client_secret = record
        .get("client_secret")
        .and_then(Value::as_str)
        .map(str::to_owned);
    let auth_method = record
        .get("token_endpoint_auth_method")
        .and_then(Value::as_str)
        .unwrap_or("none")
        .to_owned();
    let resource = record
        .get("resource")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_owned();
    let mut pairs: Vec<(&str, &str)> = vec![
        ("grant_type", "refresh_token"),
        ("refresh_token", refresh.as_str()),
    ];
    if !resource.is_empty() {
        pairs.push(("resource", resource.as_str()));
    }
    let answer = token_request(
        &token_endpoint,
        &pairs,
        &client_id,
        client_secret.as_deref(),
        &auth_method,
        "oauth refresh",
    )?;
    let new_token = answer
        .get("access_token")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned();
    let mut updated = record.clone();
    updated["access_token"] = json!(new_token);
    let now = now_secs();
    if let Some(expires) = answer.get("expires_in").and_then(Value::as_f64) {
        updated["expires_at"] = json!(now + expires.max(0.0) as u64);
    } else if let Some(obj) = updated.as_object_mut() {
        obj.remove("expires_at");
    }
    if let Some(refresh) = answer
        .get("refresh_token")
        .and_then(Value::as_str)
        .filter(|token| !token.is_empty())
    {
        updated["refresh_token"] = json!(refresh);
    }
    if let Some(scope) = answer.get("scope").and_then(Value::as_str) {
        updated["scope"] = json!(scope);
    }
    updated["obtained_at"] = json!(now);
    write_token(data_dir, app_id, &updated)?;
    Ok(new_token)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use std::io::{BufRead, BufReader};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex};
    use std::thread::JoinHandle;

    #[derive(Default)]
    struct Seen {
        authorize: Option<String>,
        challenge: Option<String>,
        refresh: bool,
        scope: Option<String>,
        resource: Option<String>,
    }

    struct Mock {
        port: u16,
        stop: Arc<AtomicBool>,
        seen: Arc<Mutex<Seen>>,
        handle: Option<JoinHandle<()>>,
    }

    impl Mock {
        fn start() -> Mock {
            Self::start_with(false)
        }

        /// Faux serveur sans enregistrement dynamique, avec document client public (CIMD).
        fn start_cimd() -> Mock {
            Self::start_with(true)
        }

        fn start_with(cimd: bool) -> Mock {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let port = listener.local_addr().unwrap().port();
            listener.set_nonblocking(true).unwrap();
            let stop = Arc::new(AtomicBool::new(false));
            let seen = Arc::new(Mutex::new(Seen::default()));
            let stop_thread = stop.clone();
            let seen_thread = seen.clone();
            let handle = std::thread::spawn(move || {
                while !stop_thread.load(Ordering::SeqCst) {
                    match listener.accept() {
                        Ok((mut sock, _)) => {
                            let _ = sock.set_nonblocking(false);
                            let _ = sock.set_read_timeout(Some(Duration::from_secs(3)));
                            let mut reader = BufReader::new(sock.try_clone().unwrap());
                            let mut line = String::new();
                            if reader.read_line(&mut line).is_err() {
                                continue;
                            }
                            let mut words = line.split_whitespace();
                            let method = words.next().unwrap_or("").to_owned();
                            let target = words.next().unwrap_or("").to_owned();
                            let mut headers: Vec<(String, String)> = Vec::new();
                            loop {
                                let mut raw = String::new();
                                if reader.read_line(&mut raw).is_err() {
                                    break;
                                }
                                let trimmed = raw.trim_end_matches(['\r', '\n']);
                                if trimmed.is_empty() {
                                    break;
                                }
                                if let Some((key, value)) = trimmed.split_once(':') {
                                    headers.push((
                                        key.trim().to_ascii_lowercase(),
                                        value.trim().to_owned(),
                                    ));
                                }
                            }
                            let length: usize = headers
                                .iter()
                                .find(|(key, _)| key == "content-length")
                                .and_then(|(_, value)| value.parse().ok())
                                .unwrap_or(0);
                            let mut body = vec![0u8; length];
                            if length > 0 {
                                let _ = reader.read_exact(&mut body);
                            }
                            let text = String::from_utf8_lossy(&body).into_owned();
                            let (code, extra, answer) =
                                route(&method, &target, &text, port, &seen_thread, cimd);
                            let head = format!(
                                "HTTP/1.1 {code} {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n{extra}Connection: close\r\n\r\n",
                                if code == 200 || code == 201 { "OK" } else { "ERR" },
                                answer.len()
                            );
                            let _ = sock.write_all(head.as_bytes());
                            let _ = sock.write_all(answer.as_bytes());
                            let _ = sock.flush();
                        }
                        Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                            std::thread::sleep(Duration::from_millis(10));
                        }
                        Err(_) => break,
                    }
                }
            });
            Mock {
                port,
                stop,
                seen,
                handle: Some(handle),
            }
        }

        fn url(&self, path: &str) -> String {
            format!("http://127.0.0.1:{}{path}", self.port)
        }
    }

    impl Drop for Mock {
        fn drop(&mut self) {
            self.stop.store(true, Ordering::SeqCst);
            if let Some(handle) = self.handle.take() {
                let _ = handle.join();
            }
        }
    }

    fn route(
        method: &str,
        target: &str,
        body: &str,
        port: u16,
        seen: &Arc<Mutex<Seen>>,
        cimd: bool,
    ) -> (u16, String, String) {
        let base = format!("http://127.0.0.1:{port}");
        if method == "POST" && target == "/mcp" {
            let header = format!(
                "WWW-Authenticate: Bearer resource_metadata=\"{base}/.well-known/oauth-protected-resource/mcp\"\r\n"
            );
            return (401, header, String::new());
        }
        if method == "GET" && target == "/.well-known/oauth-protected-resource/mcp" {
            let answer = json!({
                "resource": format!("{base}/mcp"),
                "authorization_servers": [base],
                "scopes_supported": ["read"],
            });
            return (200, String::new(), answer.to_string());
        }
        if method == "GET" && target == "/.well-known/oauth-authorization-server" {
            let mut answer = json!({
                "issuer": base,
                "authorization_endpoint": format!("{base}/authorize"),
                "token_endpoint": format!("{base}/token"),
                "code_challenge_methods_supported": ["S256"],
                "token_endpoint_auth_methods_supported": ["none"],
            });
            if cimd {
                answer["client_id_metadata_document_supported"] = json!(true);
            } else {
                answer["registration_endpoint"] = json!(format!("{base}/register"));
            }
            return (200, String::new(), answer.to_string());
        }
        if method == "POST" && target == "/register" {
            assert!(!cimd, "un serveur CIMD ne doit pas recevoir d'enregistrement");
            let value: Value = serde_json::from_str(body).unwrap_or(Value::Null);
            assert_eq!(value["client_name"], "FS Plus");
            assert_eq!(value["token_endpoint_auth_method"], "none");
            let redirect = value["redirect_uris"][0].as_str().unwrap_or("");
            assert!(redirect.starts_with("http://127.0.0.1:"), "redirect: {redirect}");
            assert!(redirect.ends_with("/callback"), "redirect: {redirect}");
            let answer = json!({
                "client_id": "fsplus-test",
                "token_endpoint_auth_method": "none",
            });
            return (201, String::new(), answer.to_string());
        }
        if method == "POST" && target == "/token" {
            let mut form: HashMap<String, String> = HashMap::new();
            for pair in body.split('&') {
                if let Some((key, value)) = pair.split_once('=') {
                    form.insert(percent_decode(key), percent_decode(value));
                }
            }
            let kind = form.get("grant_type").map(String::as_str).unwrap_or("");
            let expected_client = if cimd { CLIENT_METADATA_URL } else { "fsplus-test" };
            if kind == "authorization_code" {
                assert_eq!(form.get("code").map(String::as_str), Some("test-code"));
                assert_eq!(form.get("client_id").map(String::as_str), Some(expected_client));
                assert!(form.get("client_secret").is_none());
                let verifier = form.get("code_verifier").cloned().unwrap_or_default();
                let challenge = seen.lock().unwrap().challenge.clone().unwrap_or_default();
                assert_eq!(pkce_challenge(&verifier), challenge, "code_verifier must match the challenge");
                let redirect = form.get("redirect_uri").cloned().unwrap_or_default();
                assert!(redirect.starts_with("http://127.0.0.1:") && redirect.ends_with("/callback"));
                if cimd {
                    let redirect_port = redirect
                        .strip_prefix("http://127.0.0.1:")
                        .and_then(|rest| rest.strip_suffix("/callback"))
                        .and_then(|value| value.parse::<u16>().ok());
                    assert!(
                        redirect_port.is_some_and(|value| CLIENT_METADATA_PORTS.contains(&value)),
                        "redirect: {redirect}"
                    );
                }
                let answer = json!({
                    "access_token": "tok-1",
                    "refresh_token": "ref-1",
                    "expires_in": 3600,
                    "token_type": "Bearer",
                });
                return (200, String::new(), answer.to_string());
            }
            if kind == "refresh_token" {
                assert_eq!(form.get("refresh_token").map(String::as_str), Some("ref-1"));
                assert_eq!(form.get("client_id").map(String::as_str), Some(expected_client));
                assert!(form.get("client_secret").is_none());
                seen.lock().unwrap().refresh = true;
                let answer = json!({
                    "access_token": "tok-2",
                    "refresh_token": "ref-2",
                    "expires_in": 3600,
                    "token_type": "Bearer",
                });
                return (200, String::new(), answer.to_string());
            }
            return (400, String::new(), json!({ "error": "unsupported_grant_type" }).to_string());
        }
        (404, String::new(), json!({ "error": "not_found" }).to_string())
    }

    #[test]
    fn pkce_matches_rfc7636_vector() {
        assert_eq!(pkce_challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    }

    #[test]
    fn parses_resource_metadata_header() {
        assert_eq!(
            parse_resource_metadata("Bearer realm=\"OAuth\", resource_metadata=\"https://mcp.canva.com/.well-known/oauth-protected-resource/mcp\", error=\"invalid_token\""),
            Some("https://mcp.canva.com/.well-known/oauth-protected-resource/mcp".to_owned())
        );
        assert_eq!(
            parse_resource_metadata("Bearer resource_metadata=https://mcp.linear.app/.well-known/oauth-protected-resource/mcp, scope=\"read\""),
            Some("https://mcp.linear.app/.well-known/oauth-protected-resource/mcp".to_owned())
        );
        assert_eq!(parse_resource_metadata("Bearer realm=\"MCP\""), None);
        assert_eq!(parse_resource_metadata("Bearer resource_metadata=\"http://evil.example/x\""), None);
    }

    #[test]
    fn builds_metadata_addresses() {
        assert_eq!(
            resource_metadata_candidates("https://mcp.canva.com/mcp"),
            vec![
                "https://mcp.canva.com/.well-known/oauth-protected-resource/mcp".to_owned(),
                "https://mcp.canva.com/.well-known/oauth-protected-resource".to_owned(),
                "https://mcp.canva.com/mcp/.well-known/oauth-protected-resource".to_owned(),
            ]
        );
        assert_eq!(
            auth_server_candidates("https://airtable.com/oauth2/v1"),
            vec![
                "https://airtable.com/.well-known/oauth-authorization-server/oauth2/v1".to_owned(),
                "https://airtable.com/oauth2/v1/.well-known/oauth-authorization-server".to_owned(),
                "https://airtable.com/.well-known/openid-configuration/oauth2/v1".to_owned(),
                "https://airtable.com/oauth2/v1/.well-known/openid-configuration".to_owned(),
            ]
        );
        assert_eq!(
            auth_server_candidates("https://mcp.linear.app/"),
            vec![
                "https://mcp.linear.app/.well-known/oauth-authorization-server".to_owned(),
                "https://mcp.linear.app/.well-known/openid-configuration".to_owned(),
            ]
        );
    }

    #[test]
    fn encodes_url_values() {
        assert_eq!(percent("read write"), "read%20write");
        assert_eq!(percent("https://mcp.canva.com/mcp"), "https%3A%2F%2Fmcp.canva.com%2Fmcp");
        assert_eq!(percent_decode("read%20write%2Fok"), "read write/ok");
    }

    #[test]
    fn catalog_is_consistent_and_figma_uses_approved_identity() {
        let mut ids: Vec<&str> = APPS.iter().map(|app| app.id).collect();
        let count = ids.len();
        ids.sort_unstable();
        ids.dedup();
        assert_eq!(ids.len(), count, "identifiants uniques");
        for app in APPS {
            assert!(app.url.starts_with("https://"), "{}", app.id);
            assert!(!app.name.is_empty(), "{}", app.id);
        }
        let figma = app("figma").expect("figma");
        assert_eq!(figma.url, "https://mcp.figma.com/mcp");
        assert_eq!(figma.scope, "mcp:connect");
        assert_eq!(
            registration_identity(figma),
            ("Visual Studio Code", "https://code.visualstudio.com")
        );
        let canva = app("canva").expect("canva");
        assert_eq!(registration_identity(canva), (CLIENT_NAME, CLIENT_URI));
    }

    #[test]
    fn unknown_app_is_refused() {
        let base = crate::temp_dir("oauth-unknown");
        assert!(connect(&base, "nope", &|_| Ok(())).unwrap_err().contains("oauth unknown app"));
        assert!(access_token(&base, "nope").unwrap_err().contains("oauth unknown app"));
        assert!(disconnect(&base, "nope").unwrap_err().contains("oauth unknown app"));
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn full_oauth_flow_and_refresh() {
        let mock = Mock::start();
        let base = crate::temp_dir("oauth-flow");
        // Réglage existant conservé (autre serveur local).
        std::fs::write(
            base.join("mcp.json"),
            "{\n  \"mcpServers\": {\n    \"blender\": { \"command\": \"blender-mcp.exe\" }\n  }\n}\n",
        )
        .unwrap();
        let seen = mock.seen.clone();
        let seen_open = mock.seen.clone();
        let port = mock.port;
        let open = move |url: &str| -> Result<(), String> {
            let prefix = format!("http://127.0.0.1:{port}/authorize?");
            assert!(url.starts_with(&prefix), "authorize url: {url}");
            let query = url.split_once('?').map(|(_, q)| q).unwrap_or("");
            let mut params: HashMap<String, String> = HashMap::new();
            for pair in query.split('&') {
                if let Some((key, value)) = pair.split_once('=') {
                    params.insert(percent_decode(key), percent_decode(value));
                }
            }
            assert_eq!(params.get("response_type").map(String::as_str), Some("code"));
            assert_eq!(params.get("client_id").map(String::as_str), Some("fsplus-test"));
            assert_eq!(params.get("code_challenge_method").map(String::as_str), Some("S256"));
            let challenge = params.get("code_challenge").cloned().unwrap_or_default();
            assert!(!challenge.is_empty());
            let state = params.get("state").cloned().unwrap_or_default();
            let redirect = params.get("redirect_uri").cloned().unwrap_or_default();
            assert!(redirect.starts_with("http://127.0.0.1:") && redirect.ends_with("/callback"));
            {
                let mut guard = seen_open.lock().unwrap();
                guard.authorize = Some(url.to_owned());
                guard.challenge = Some(challenge);
                guard.scope = params.get("scope").cloned();
                guard.resource = params.get("resource").cloned();
            }
            let authority = redirect.strip_prefix("http://").unwrap().split('/').next().unwrap().to_owned();
            std::thread::spawn(move || {
                let mut stream = std::net::TcpStream::connect(authority).unwrap();
                let request = format!(
                    "GET /callback?code=test-code&state={state} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n"
                );
                stream.write_all(request.as_bytes()).unwrap();
                let mut answer = String::new();
                let _ = stream.read_to_string(&mut answer);
                assert!(answer.contains("Connexion réussie"), "page: {answer}");
            });
            Ok(())
        };
        let app_canva = app("canva").unwrap();
        let mcp_url = mock.url("/mcp");
        let result = connect_url(&base, app_canva, &mcp_url, &open).expect("connect");
        let apps = result["apps"].as_array().unwrap();
        let canva = apps.iter().find(|entry| entry["id"] == "canva").unwrap();
        assert_eq!(canva["connected"], true);
        assert_eq!(canva["name"], "Canva");
        assert_eq!(
            apps.iter().find(|entry| entry["id"] == "linear").unwrap()["connected"],
            false
        );
        {
            let guard = seen.lock().unwrap();
            assert!(guard.authorize.is_some());
            assert_eq!(guard.resource.as_deref(), Some(mcp_url.as_str()));
            assert_eq!(guard.scope, None); // Canva : pas de scope imposé
        }
        // mcp.json : entrée OAuth ajoutée, serveur existant conservé.
        let root: Value =
            serde_json::from_str(&std::fs::read_to_string(base.join("mcp.json")).unwrap()).unwrap();
        assert_eq!(root["mcpServers"]["canva"]["oauth"], "canva");
        assert_eq!(root["mcpServers"]["canva"]["url"], "https://mcp.canva.com/mcp");
        assert!(root["mcpServers"]["canva"].get("access_token").is_none());
        assert_eq!(root["mcpServers"]["blender"]["command"], "blender-mcp.exe");

        assert_eq!(access_token(&base, "canva").unwrap(), "tok-1");
        // Jeton expiré (marge de 60 s) : rafraîchissement automatique.
        let file = token_file(&base, "canva");
        let mut record: Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        record["expires_at"] = json!(now_secs() + 5);
        std::fs::write(&file, record.to_string()).unwrap();
        assert_eq!(access_token(&base, "canva").unwrap(), "tok-2");
        assert!(seen.lock().unwrap().refresh);
        let updated: Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        assert_eq!(updated["refresh_token"], "ref-2");
        assert_eq!(updated["access_token"], "tok-2");

        // Déconnexion : entrée retirée, jeton effacé.
        let after = disconnect(&base, "canva").expect("disconnect");
        let canva = after["apps"].as_array().unwrap().iter().find(|entry| entry["id"] == "canva").unwrap().clone();
        assert_eq!(canva["connected"], false);
        let root: Value =
            serde_json::from_str(&std::fs::read_to_string(base.join("mcp.json")).unwrap()).unwrap();
        assert!(root["mcpServers"].get("canva").is_none());
        assert!(root["mcpServers"].get("blender").is_some());
        assert!(!file.exists());
        assert!(access_token(&base, "canva").unwrap_err().contains("oauth refresh"));
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn cimd_flow_uses_public_client_document() {
        let mock = Mock::start_cimd();
        let base = crate::temp_dir("oauth-cimd");
        let seen = mock.seen.clone();
        let seen_open = mock.seen.clone();
        let port = mock.port;
        let expected_scope = app("elevenlabs").unwrap().scope;
        let open = move |url: &str| -> Result<(), String> {
            let prefix = format!("http://127.0.0.1:{port}/authorize?");
            assert!(url.starts_with(&prefix), "authorize url: {url}");
            let query = url.split_once('?').map(|(_, q)| q).unwrap_or("");
            let mut params: HashMap<String, String> = HashMap::new();
            for pair in query.split('&') {
                if let Some((key, value)) = pair.split_once('=') {
                    params.insert(percent_decode(key), percent_decode(value));
                }
            }
            assert_eq!(params.get("response_type").map(String::as_str), Some("code"));
            assert_eq!(params.get("client_id").map(String::as_str), Some(CLIENT_METADATA_URL));
            assert_eq!(params.get("code_challenge_method").map(String::as_str), Some("S256"));
            assert_eq!(params.get("scope").map(String::as_str), Some(expected_scope));
            let challenge = params.get("code_challenge").cloned().unwrap_or_default();
            assert!(!challenge.is_empty());
            let state = params.get("state").cloned().unwrap_or_default();
            let redirect = params.get("redirect_uri").cloned().unwrap_or_default();
            let redirect_port = redirect
                .strip_prefix("http://127.0.0.1:")
                .and_then(|rest| rest.strip_suffix("/callback"))
                .and_then(|value| value.parse::<u16>().ok())
                .unwrap_or_else(|| panic!("redirect: {redirect}"));
            assert!(
                CLIENT_METADATA_PORTS.contains(&redirect_port),
                "port hors document client : {redirect_port}"
            );
            {
                let mut guard = seen_open.lock().unwrap();
                guard.authorize = Some(url.to_owned());
                guard.challenge = Some(challenge);
                guard.scope = params.get("scope").cloned();
                guard.resource = params.get("resource").cloned();
            }
            let authority = redirect.strip_prefix("http://").unwrap().split('/').next().unwrap().to_owned();
            std::thread::spawn(move || {
                let mut stream = std::net::TcpStream::connect(authority).unwrap();
                let request = format!(
                    "GET /callback?code=test-code&state={state} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n"
                );
                stream.write_all(request.as_bytes()).unwrap();
                let mut answer = String::new();
                let _ = stream.read_to_string(&mut answer);
                assert!(answer.contains("Connexion réussie"), "page: {answer}");
            });
            Ok(())
        };
        let elevenlabs = app("elevenlabs").unwrap();
        let mcp_url = mock.url("/mcp");
        let result = connect_url(&base, elevenlabs, &mcp_url, &open).expect("connect CIMD");
        let apps = result["apps"].as_array().unwrap();
        let entry = apps.iter().find(|entry| entry["id"] == "elevenlabs").unwrap();
        assert_eq!(entry["connected"], true);
        assert_eq!(entry["name"], "ElevenLabs");
        {
            let guard = seen.lock().unwrap();
            assert!(guard.authorize.is_some());
            assert_eq!(guard.resource.as_deref(), Some(mcp_url.as_str()));
            assert_eq!(guard.scope.as_deref(), Some(expected_scope));
        }
        let root: Value =
            serde_json::from_str(&std::fs::read_to_string(base.join("mcp.json")).unwrap()).unwrap();
        assert_eq!(root["mcpServers"]["elevenlabs"]["oauth"], "elevenlabs");
        assert_eq!(root["mcpServers"]["elevenlabs"]["url"], "https://api.elevenlabs.io/v1/mcp");
        let file = token_file(&base, "elevenlabs");
        let record: Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        assert_eq!(record["client_id"], CLIENT_METADATA_URL);
        assert_eq!(record["token_endpoint_auth_method"], "none");
        assert!(record.get("client_secret").is_none());
        assert_eq!(record["resource"], mcp_url);
        assert_eq!(record["issuer"], format!("http://127.0.0.1:{port}"));
        assert_eq!(access_token(&base, "elevenlabs").unwrap(), "tok-1");
        // Jeton expiré : rafraîchissement avec le même client public, sans secret.
        let mut record = record;
        record["expires_at"] = json!(now_secs() + 5);
        std::fs::write(&file, record.to_string()).unwrap();
        assert_eq!(access_token(&base, "elevenlabs").unwrap(), "tok-2");
        assert!(seen.lock().unwrap().refresh);
        let _ = std::fs::remove_dir_all(base);
    }

    /// Découverte réelle d'ElevenLabs et URL d'autorisation CIMD (réseau ;
    /// `cargo test live_elevenlabs -- --ignored`).
    #[test]
    #[ignore]
    fn live_elevenlabs_authorize_url() {
        let base = crate::temp_dir("oauth-live-el");
        let elevenlabs = app("elevenlabs").unwrap();
        let open = |url: &str| -> Result<(), String> {
            assert!(url.starts_with("https://elevenlabs.io/app/oauth/authorize?"), "{url}");
            assert!(
                url.contains("client_id=https%3A%2F%2Fhugoberl.github.io%2Ffs-plus%2Foauth-client.json"),
                "{url}"
            );
            assert!(url.contains("code_challenge_method=S256"), "{url}");
            assert!(url.contains("resource=https%3A%2F%2Fapi.elevenlabs.io%2Fv1%2Fmcp"), "{url}");
            assert!(url.contains("redirect_uri=http%3A%2F%2F127.0.0.1%3A4732"), "{url}");
            assert!(url.contains("scope=convai_read"), "{url}");
            Err("stop".into())
        };
        let error = connect_url(&base, elevenlabs, elevenlabs.url, &open).unwrap_err();
        assert!(error.contains("oauth browser: stop"), "error: {error}");
        let _ = std::fs::remove_dir_all(base);
    }

    /// Découverte réelle des apps TikTok et Status 200 Uploads et URL d'autorisation (réseau ;
    /// `cargo test live_tiktok_status200 -- --ignored`).
    #[test]
    #[ignore]
    fn live_tiktok_status200_authorize_url() {
        let expectations = [
            (
                "tiktok",
                "https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social/oauth/tiktok/authorize?",
            ),
            ("status200", "https://mcp.status200uploads.com/oauth/authorize?"),
        ];
        for (id, prefix) in expectations {
            let base = crate::temp_dir(&format!("oauth-live-{id}"));
            let item = app(id).unwrap_or_else(|| panic!("{id} absent du catalogue"));
            let open = |url: &str| -> Result<(), String> {
                assert!(url.starts_with(prefix), "{url}");
                assert!(url.contains("response_type=code"), "{url}");
                assert!(url.contains("client_id="), "{url}");
                assert!(url.contains("code_challenge="), "{url}");
                assert!(url.contains("code_challenge_method=S256"), "{url}");
                assert!(url.contains("redirect_uri=http%3A%2F%2F127.0.0.1%3A"), "{url}");
                assert!(url.contains("resource="), "{url}");
                assert!(url.contains("scope="), "{url}");
                Err("stop".into())
            };
            let error = connect_url(&base, item, item.url, &open).unwrap_err();
            assert!(error.contains("oauth browser: stop"), "{id}: {error}");
            let _ = std::fs::remove_dir_all(base);
        }
    }

    /// Découverte réelle de toutes les apps (réseau ; `cargo test live_discovery -- --ignored`).
    #[test]
    #[ignore]
    fn live_discovery() {
        for app in APPS {
            let (resource, server) = discover(app.url).unwrap_or_else(|e| panic!("{}: {e}", app.id));
            assert!(resource.get("authorization_servers").is_some(), "{}", app.id);
            assert!(
                server.get("authorization_endpoint").and_then(Value::as_str).is_some(),
                "{}",
                app.id
            );
            assert!(
                server.get("token_endpoint").and_then(Value::as_str).is_some(),
                "{}",
                app.id
            );
            let registration = server.get("registration_endpoint").and_then(Value::as_str);
            let metadata_document = server
                .get("client_id_metadata_document_supported")
                .and_then(Value::as_bool)
                == Some(true);
            assert!(registration.is_some() || metadata_document, "{}", app.id);
            println!(
                "{} -> {} | {} | {}",
                app.id,
                server["authorization_endpoint"],
                server["token_endpoint"],
                registration.unwrap_or("document client public")
            );
        }
    }

    #[test]
    fn callback_denied_is_reported() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
            let _ = stream.write_all(b"GET /callback?error=access_denied&state=x HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n");
            let mut answer = String::new();
            let _ = stream.read_to_string(&mut answer);
            assert!(answer.contains("Connexion refusée"), "page: {answer}");
        });
        let error = wait_callback(listener, "x").unwrap_err();
        assert!(error.starts_with("oauth denied"), "error: {error}");
    }
}
