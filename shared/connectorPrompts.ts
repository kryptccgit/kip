// Things to ask once a connector is added: two or three per directory entry, by its id in CONNECTOR_PRESETS.
// A click puts one in the message box and sends nothing (ConnectorsTab.tsx). Anything in angle brackets is for the
// person to fill in. They are written for this app; none is copied from another app's catalog.

export const CONNECTOR_PROMPTS: Record<string, string[]> = {
  // Search and web
  exa: ['Search the web for <topic> and give me the five best sources, each with one line on why.', 'Find the official docs for <library> and tell me what changed in its latest major version.'],
  tavily: ['Search for <topic>, read the top results, and write a short summary with links.', 'Crawl <site> and list every page about <subject>.'],
  'brave-search': ['Search for news about <topic> from the last week and list it by date.', 'Find three independent sources on <claim> and say whether they agree.'],
  firecrawl: ['Scrape <url> into clean text and pull out <what I need>.', 'Crawl <site> and make a table of every pricing plan it lists.'],
  perplexity: ['Answer with sources: <question>.', 'Compare <option A> and <option B> for <use>, with a source for each claim.'],
  parallel: ['Research <question> in depth and say how sure you are of each finding.', 'Read <url> and extract <fields> as a table.'],
  jina: ['Read <url> as text and summarise it in ten lines.', 'Search for <topic> and rerank the results by how well they answer <question>.'],
  apify: ['Find an Actor that scrapes <site or kind of data> and say what it costs to run.', 'Run <actor> on <input> and show me the first twenty rows.'],
  context7: ['Look up the current docs for <library> and show how to <task>.', 'Check this file against the current <library> docs and list any call that is out of date.'],
  deepwiki: ['Explain how <owner/repo> is put together: its main parts and how they talk.', 'In <owner/repo>, where is <behaviour> handled? Name the files.'],

  // Code and dev
  github: ['List my open pull requests and say what each is waiting on.', 'Read issue #<number> and plan a fix in this project. Change nothing yet.', 'Why did the last Actions run on <branch> fail? Show the step and its error.'],
  gitlab: ['List my open merge requests and say what each is waiting on.', 'Read issue <number> in <group/project> and plan a fix here. Change nothing yet.', 'Why did the last pipeline on <branch> fail? Show the job and its error.'],
  linear: ['Show the issues assigned to me in the current cycle, by priority.', 'Read <issue id> and plan the work in this project. Change nothing yet.', 'Write up this bug as a Linear issue: <what happened>. Show it to me before you create it.'],
  sentry: ['What are the most frequent unresolved errors this week, and where in the code does each start?', 'Read <issue link>, find the cause in this project, and propose a fix.'],
  posthog: ['How did <event> trend over the last 30 days?', 'List the feature flags that are fully rolled out and still checked in this code.'],
  datadog: ['Which monitors are alerting now, and what changed just before each?', 'Search the logs of <service> for errors in the last hour and group them by message.'],
  jam: ['Open <jam link> and tell me what went wrong, from its console and network logs.', 'Read <jam link>, reproduce it here, and propose a fix.'],
  huggingface: ['Find models for <task> under <size>, sorted by downloads.', 'Summarise the paper <title or link> and list what code or weights exist for it.'],
  postman: ['List my workspaces and the collections in <workspace>.', 'Compare the requests in <collection> with the routes in this project and list what is missing on either side.'],
  grafana: ['Which alerts are firing, and what do their panels show for the last hour?', 'Find the dashboards about <service> and summarise what each tracks.'],
  buildkite: ['Why did the last build of <pipeline> fail? Show the job and the lines of its log that matter.', 'List the builds running now and how long each has taken.'],
  'shopify-dev': ['Show the current Admin API way to <task>, with the query.', 'Check this file against the current Shopify API and list anything deprecated.'],

  // Work and docs
  notion: ['Find the page about <topic> and summarise it.', 'Write what we just did as a page under <parent page>. Show me the text first.'],
  atlassian: ['Show the Jira issues assigned to me that are in progress.', 'Read <issue key> and plan the work in this project. Change nothing yet.', 'Find the Confluence page on <topic> and list what in it is out of date against this code.'],
  clickup: ['List my tasks due this week, by due date.', 'Make a task from this: <what needs doing>. Show it to me before you create it.'],
  monday: ['Show the items assigned to me on <board>, by status.', 'Add an item to <board> for <what needs doing>. Show it to me first.'],
  airtable: ['List the tables in <base> and what each field holds.', 'Find the records in <table> where <condition> and show them as a table.'],
  todoist: ['What is due today and overdue?', 'Add these as tasks in <project>: <list>.'],
  intercom: ['Summarise the open conversations about <topic> from the last week.', 'What are customers asking most often this month? Group it and count.'],
  slack: ['Find what was said about <topic> in <channel> this week and summarise it.', 'Draft a message to <channel> about <news>. Show it to me before you send it.'],
  asana: ['List my tasks due this week, by project.', 'Make a task in <project> for <what needs doing>. Show it to me first.'],
  hubspot: ['List the deals that changed stage this week.', 'Find the contact <name or company> and summarise our last three touches.'],
  box: ['Find the file about <topic> and summarise it.', 'List what is in <folder> and when each file last changed.'],

  // Google
  gmail: ['Summarise my unread mail from today, most important first.', 'Draft a reply to the last mail from <person>. Do not send it.'],
  'google-drive': ['Find the file about <topic> and summarise it.', 'List the files in <folder> that changed this week.'],
  'google-docs': ['Read <document> and list its open questions.', 'Write <what> as a new Google Doc. Show me the text first.'],
  'google-sheets': ['Read <spreadsheet> and tell me what each sheet holds.', 'In <spreadsheet>, find the rows where <condition> and total <column>.'],
  'google-slides': ['Read <deck> and write a one-line summary per slide.', 'Make a five-slide deck from this: <notes>. Show me the outline first.'],
  'google-calendar': ['What is on my calendar tomorrow?', 'Find a free hour this week for <meeting> with <people>. Do not book it yet.'],
  'google-maps': ['How long is the trip from <place> to <place> at <time>?', 'Find <kind of place> near <address>, with ratings.'],

  // Data
  supabase: ['List the tables in <project> and their row-level security policies.', 'Write a migration that adds <change>. Show the SQL and run nothing.'],
  neon: ['List my projects and their branches.', 'Make a branch of <project> and try this migration on it: <change>.'],
  prisma: ['Show the schema of <database> and point out missing indexes.', 'Write a migration for <change>. Show it and run nothing.'],
  postgres: ['Describe the tables and how they join.', 'Write and run a read-only query for <question>.'],
  mongodb: ['List the collections and the shape of a document in each.', 'Find the documents in <collection> where <condition>.'],

  // Cloud and deploy
  cloudflare: ['List my Workers and when each was last deployed.', 'Why is <worker> failing? Read its recent logs.'],
  'cloudflare-docs': ['Show the current way to <task> on Workers, with code.', 'What limits apply to <product> on the free plan?'],
  netlify: ['List my sites and the state of each one’s last deploy.', 'Why did the last deploy of <site> fail? Show the log lines that matter.'],
  railway: ['List my services and which are unhealthy.', 'Read the logs of <service> for the last hour and say what is wrong.'],
  render: ['List my services and the state of each one’s last deploy.', 'Why did <service> restart? Read its logs.'],
  'aws-knowledge': ['Show the current AWS way to <task>.', 'Which regions have <service>, and what does it cost in <region>?'],
  azure: ['List the resources in <resource group> and what each costs this month.', 'Why is <app> failing? Read its recent logs.'],
  kubernetes: ['Which pods are not ready, and why?', 'Show the events and the last logs for <deployment> in <namespace>.'],

  // Business
  stripe: ['List the payments that failed this week and why.', 'Show the current way to <task> with the Stripe API, with code for this project.'],
  paypal: ['List this week’s transactions and total them by day.', 'Draft an invoice for <customer> for <amount>. Do not send it.'],
  resend: ['List the mail that bounced this week and why.', 'Draft a mail to <audience> about <news>. Do not send it.'],

  // Design and sites
  miro: ['Read <board> and write its content as an outline.', 'Draw this project’s architecture as a diagram on <board>.'],
  'figma-desktop': ['Build the frame I have selected in Figma as a component in this project, using our existing styles.', 'List the colours, type sizes and spacing the selected frame uses.'],
  canva: ['Find my designs about <topic>.', 'Make a <kind of design> for <purpose>. Show me the plan before you create it.'],
  webflow: ['List my sites and their collections.', 'Add a draft item to <collection> from this: <content>. Do not publish it.'],
  wix: ['List the pages and collections of <site>.', 'Add a draft blog post from this: <content>. Do not publish it.'],
  'krypt-bio': ['Show my Krypt Bio page as it stands.', 'Add a link to <url> named <name>. Show me the change first.'],
  higgsfield: ['Make an image of <subject> in <style>.', 'Turn <image> into a five-second clip: <motion>.'],

  // App hubs
  zapier: ['List the actions I have turned on.', 'Use <action> to <task>. Show me what you will send first.'],
  composio: ['List the apps I have connected.', 'In <app>, <task>. Show me what you will send first.'],
  make: ['List my scenarios and when each last ran.', 'Run <scenario> with <input> and show the result.'],
  n8n: ['List the workflows I can run.', 'Run <workflow> with <input> and show the result.'],
  arcade: ['List the tools I have turned on.', 'Use <tool> to <task>. Show me what you will send first.'],

  // On this computer
  mobile: ['Open the app on the running emulator, go through sign-up, and screenshot each screen.', 'Tap through <flow> and tell me where it breaks.'],
  'ios-simulator': ['Open the app in the Simulator and screenshot each screen of <flow>.', 'Read the current screen and list what a screen reader would say.'],
  playwright: ['Open <url>, go through <flow>, and screenshot each step.', 'Open the app at <local address> and list every console error on the first page.'],
  'chrome-devtools': ['Open <url> and list the failed network requests and console errors.', 'Record a performance trace of <url> loading and say what is slowest.'],
  filesystem: ['List what is in the extra folder and what each part is for.', 'Find <thing> in the extra folder and compare it with this project’s copy.'],
  obsidian: ['Find my notes about <topic> and summarise them.', 'Write what we just did as a note in <folder>. Show me the text first.'],
  docker: ['List the MCP servers the Docker gateway offers.', 'Use <server> from the gateway to <task>.'],
  memory: ['What do you remember about this project?', 'Remember this: <fact>.'],
  'sequential-thinking': ['Think through <problem> step by step before you answer.', 'Plan <task> in numbered steps and say which step is the riskiest.'],
};
