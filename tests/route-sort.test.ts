// How Auto sorts a message by its words (electron/route.ts): 228 messages the rules were written against, 66 written
// afterwards and never tuned to, and the benchmark's own prompts. A change to a regex there is measured here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TASKS } from '../bench/tasks.mjs';
import * as route from '../electron/route';
import { DEFAULT_ROUTING, TIERS, type ThreadMeta, type Tier } from '../shared/types';

/** gold: the smallest tier a careful person would accept. prev: the thread's tier before (none: its first message). cold: no longer cached. */
interface Row {
  gold: 's' | 'n' | 'h';
  g: string;
  text: string;
  prev?: 's' | 'n' | 'h';
  cold?: boolean;
}
type Opts = Partial<Pick<Row, 'prev' | 'cold'>>;
const F = (gold: Row['gold'], g: string, rows: Array<string | [string, Opts]>, all: Opts = {}): Row[] => rows.map((r) => (Array.isArray(r) ? { gold, g, text: r[0], ...all, ...r[1] } : { gold, g, text: r, ...all }));

const CORPUS: Row[] = [
 // terse tasks with no word on the TASK list, first message
 ...F('n','terse task',['dark mode pls','install tailwind','deploy to vercel','clean up the css','translate the page to german','style the navbar','sort the list by date','speed up the homepage','dockerize this app','center the div in the hero','port this to rust','upgrade to react 19','finish the todo page','get the tests passing','merge the two config files','paginate the users table','localize the settings screen','swap moment for dayjs','split app.js into modules','login page looks broken on mobile','header overlaps the logo','build fails on windows','cart total is off by one cent','hide the sidebar on small screens']),
 // ordinary tasks, chatty or plain
 ...F('n','plain task',['fix the bug in calc.py','add a logout button to the header','can you make the footer sticky','hey so the export button does nothing when i click it, could you take a look and fix it?','I want the search box to remember my last five searches, stored locally','please write unit tests for utils/date.ts','update the readme with the new install steps','there is a weird gap under the nav on iphone, i think its the safe area thing, sort it out please','when a user signs up twice with the same email we get a 500. should be a friendly message instead','change the primary color to teal everywhere and make sure the contrast still passes','convert the callbacks in fetcher.js to async await','add rate limiting to the /login endpoint, 5 tries a minute per ip','make a small script that renames all my photos by date taken','the csv import drops the last row, see import.py','create a contact form that emails me']),
 // typos and slang
 ...F('n','typos, slang',['fxi teh login bug','ad a dark mdoe toggle','yo hook me up w a loading spinner on the submit btn','mak the buton biger','remvoe the old api calls form client.js','lol the menu is busted again on mobile, sort it','gimme a landing page for my dog walking biz','ngl the signup flow is mid, clean it up']),
 // other languages, work
 ...F('n','other language, work',['arregla el login','Behebe den Fehler in calc.py','Füge einen Dunkelmodus hinzu','ajoute un bouton de déconnexion','corrige les tests qui échouent','修复登录页面的错误','ログイン画面のバグを直して','로그인 버그 고쳐줘','добавь тёмную тему','исправь ошибку в calc.py','conserta o formulário de contato','login sayfasındaki hatayı düzelt','sistemami la pagina dei contatti','أضف الوضع الداكن','डार्क मोड जोड़ दो','Kannst du bitte das Kontaktformular so umbauen, dass die Nachricht auch in der Datenbank landet?','puedes hacer que la tabla se pueda ordenar por fecha y por nombre?']),
 ...F('h','other language, hard',['重构整个认证模块，改用会话','Refaktoriere das gesamte Auth-Modul auf Sessions um, ohne die API zu brechen','migra toda la base de datos de MySQL a Postgres sin tiempo de inactividad']),
 ...F('s','other language, question',['¿qué hace este archivo?','was macht diese Funktion?','这个文件是做什么的？','merci !','danke dir','où est la config ?','gracias']),
 // questions
 ...F('s','question',['what does this regex do?','where is the config for the dev server','which port does it run on?','how do i run the tests','explain what useMemo does','show me the package.json scripts','whats the difference between let and const','who calls parseDate?','is there a changelog?','list the env vars this needs','what version of node do i need','how to undo my last commit','did you push it?','does this repo use typescript?','how many tests are there?','what branch am i on','how do i add a new env var here?','where do we update the user avatar?']),
 // acks, first or not
 ...F('s','thanks, hello',['hi','hello there','thanks!','ty that works',['perfect, thank you',{prev:'n'}],['thanks, thats all',{prev:'n'}],['nice',{prev:'n'}],['cool looks good',{prev:'n'}],'hey']),
 // tiny jobs
 ...F('s','tiny job',['commit and push','run the tests','fix the typo in the readme title','format this file','bump the version to 1.2.3','git status','add a comment above parseDate','run npm install','rename foo to bar in utils.js','push it','start the dev server']),
 // questions that are really tasks, or need real digging
 ...F('n','question that is a task',["what's causing the 500 on checkout? it only happens with coupons",'what would it take to get this passing on node 22? do it if its small','why does the websocket reconnect twice after sleep?','which tests are flaky and can you stop them being flaky','where is the memory going? app hits 2gb after an hour','show me a better way to do this and apply it','how come my build takes 9 minutes','list every place we still use the old logger and swap them over','what happens if two people buy the last ticket at the same time? make sure we dont oversell','can you deploy it?','could u look at why emails arent sending']),
 // openers in front of work
 ...F('n','opener, then work',[['ok now add stripe checkout with webhooks',{prev:'n',cold:true}],['yes, and also make the emails html',{prev:'n',cold:true}],['thanks! now add the same thing to the admin page',{prev:'n',cold:true}],['no, make it a modal instead of a new page',{prev:'n',cold:true}],['okay next one: the invoices need a pdf export',{prev:'n',cold:true}],['run the tests and fix whatever fails',{}],['continue with the payment integration',{prev:'n',cold:true}],['yep but also handle the case where the cart is empty',{prev:'n',cold:true}],['commit this, then wire up the settings page',{prev:'n',cold:true}],['format the dates properly in the whole dashboard, theyre all utc',{}],['looks good, next do the mobile layout',{prev:'n',cold:true}],['list all the todos in the code and fix the easy ones',{}],['show me the diff then update the changelog and docs',{prev:'n',cold:true}],['sounds good. can you write it up as an adr and implement step 1',{prev:'n',cold:true}],['revert that and try it with css grid instead',{prev:'n',cold:true}]]),
 // go-aheads for work the thread was planning
 ...F('n','go-ahead, everyday thread',[['yes',{prev:'n',cold:true}],['go ahead',{prev:'n',cold:true}],['do it',{prev:'n',cold:true}],['continue',{prev:'n',cold:true}],['yes do all of them',{prev:'n',cold:true}],['option 2',{prev:'n',cold:true}],['the second one',{prev:'n',cold:true}],['ok do that',{prev:'n',cold:true}],['sounds good',{prev:'n',cold:true}],['keep going',{prev:'n',cold:true}],['yes please',{prev:'n'}],['go on',{prev:'n'}]]),
 ...F('h','go-ahead, hard thread',[['go ahead',{prev:'h',cold:true}],['yes, build it like that',{prev:'h',cold:true}],['lgtm, do it',{prev:'h',cold:true}],['approved',{prev:'h',cold:true}],['continue',{prev:'h'}]]),
 // the last try did not work
 ...F('h','last try failed',[['still broken',{prev:'n'}],['that didn’t work',{prev:'n'}],["it's still not working",{prev:'n'}],['still isnt working',{prev:'n'}],['nope, same thing',{prev:'n'}],['not working',{prev:'n'}],['nothing changed',{prev:'n'}],['still getting TypeError: cannot read properties of undefined',{prev:'n'}],['the error is still there',{prev:'n'}],['it doesn’t work, the button does nothing',{prev:'n'}],['now it crashes on start',{prev:'n'}],['nah thats not it',{prev:'n'}],['you made it worse',{prev:'n'}],['still see the flicker',{prev:'n'}],["didn't fix it, look again",{prev:'n'}],['wrong again',{prev:'n'}],['sigue sin funcionar',{prev:'n'}],['geht immer noch nicht',{prev:'n'}],['ça marche toujours pas',{prev:'n'}],['还是不行',{prev:'n'}],['nope',{prev:'n'}],['isn’t fixed',{prev:'n'}],['same error as before',{prev:'n'}],['now the other test fails',{prev:'n'}]]),
 // sounds like a failure, is a new job
 ...F('n','new job, sounds like failure',[['next: the search box does not work in firefox, can you fix that',{prev:'n'}],['new one: users say password reset doesn\'t work for gmail addresses',{prev:'n'}],['great, that works. now the date filter, it does not work with ranges',{prev:'n'}],['add a message that says "try again" when the upload fails',{prev:'n'}],['write a test for the case where the coupon does not work twice',{prev:'n'}],['add a "that\'s wrong" button under each answer',{prev:'n'}]]),
 // really hard
 ...F('h','really hard',['refactor the auth module to use sessions','find the race condition that makes the queue drop jobs about once a day','design the schema for multi tenant billing, we have 40k customers','we need to move the whole app from redux to zustand without breaking anything','our p99 went from 80ms to 900ms after last weeks deploy, find out why','rewrite the parser so it is streaming and handles files bigger than memory','security audit of the payment service','make the sync engine work offline with conflict resolution','the app deadlocks when two exports run at once','split this monolith into three services with their own databases']),
 // asked for a model by name, any AI
 ...F('h','asks for a strong model',['use opus for this one: tidy the parser','use the best model you have and fix the parser','use the smartest model, fix the parser','think hard about this one, the parser is subtle','use your strongest model for the parser fix']),
 ...F('n','names a model, not asking',["don't use opus, just fix the typo and the lint errors in api.ts",'compare what we pay with opus against sonnet and add it to the cost page','the settings dropdown on fable theme has the wrong color, fix it']),
 ...F('s','asks for a cheap model',[['use haiku for this: write alt texts for the ten images',{prev:'n',cold:true}],['use the cheapest model, sort imports in all the files',{}],['quick one on luna: write a commit message for the diff',{}]]),
 // pasted errors
 ...F('n','pasted error',['TypeError: x is not a function','ENOENT: no such file ./config.json','ModuleNotFoundError: No module named requests','error TS2345: Argument of type string is not assignable to parameter of type number.\n  src/cart.ts:14:22','Traceback (most recent call last):\n  File "app.py", line 12, in <module>\n    main()\nKeyError: \'user\'','npm ERR! code ERESOLVE\nnpm ERR! ERESOLVE unable to resolve dependency tree']),
 // work that is not code
 ...F('n','not code',['write a cover letter for the frontend job at acme, resume.pdf is here','plan a 5 day trip to lisbon with kids, make a table','summarise the meeting notes in notes.md into action items','draft an email to my landlord about the heating','research the best crm for a 3 person agency and compare prices','make a spreadsheet of my subscriptions','edit my essay for clarity','find me 10 podcasts to pitch']),
 // hard words in small jobs
 ...F('s','big word, small job',['what does the security header do?','how do i run the performance test','where is the architecture doc','explain what a deadlock is','rename the migrations folder to db','is there a debug flag?','show me the profile page url','what does implement mean in this comment?']),
];

/** An ordinary day's mix, written after the rules. Do not add a phrase to the rules because it is missed here. */
const FRESH: Row[] = [
 ...F('s','fresh',['whats in the src folder','can i delete the dist folder?','what does the retry flag do','morning','thx','which file has the routes','is prettier set up here?','show me how the cart total is worked out','how do i log in as admin locally','run the linter','commit this with a good message','rename getUsr to getUser','whats the command to seed the db','does the api return dates in utc?','stop the server','did that pass?','what changed in the last commit','open the readme','cheers mate','do we have a favicon']),
 ...F('n','fresh',['put the filters in a drawer on mobile','the avatar upload spins forever on slow wifi','remember the last opened tab when i come back','wrap the api client in a retry with backoff','turn this list into cards','seo is bad, sort the meta tags out','why is my api returning 401 in prod but not locally','tests for the invoice module pls','google sign in','clean this up','the emails go to spam, any idea why? fix what you can','print stylesheet for the invoice page','switch the charts from recharts to visx','use the new endpoint for the orders page','lighthouse says 43, get it above 90','names with an apostrophe break the search','set the timeout to 30s and log when it hits','bouton annuler sur le formulaire','mach die Tabelle sortierbar','cambia el logo por el nuevo','把按钮改成蓝色','write me a bash one liner that finds files over 100mb and then deletes the ones in tmp','reply to this review politely: "app is slow and crashes"','compare these three laptops for me']),
 ...F('h','fresh',['that broke the header','still nothing on safari','it doesnt do anything','no luck, same stack trace','the bug came back','hmm no, still wrong','didnt work','you forgot the second case again','it’s still broken on mobile','nope'],{prev:'n'}),
 ...F('n','fresh',['yes go for it','yeah do 1 and 3','ok next','all of them please','yep','start with the first one','proceed'],{prev:'n',cold:true}),
 ...F('n','fresh',['now do the same for the products page','cool. next up is the footer links','also the date is in the wrong format','one more thing, the tooltip flickers','can we make it a bit bigger'],{prev:'n',cold:true}),
];

const T = { s: 'small', n: 'normal', h: 'hard' } as const;
const rank = (t: Tier): number => TIERS.indexOf(t);
const settings = { routing: { ...DEFAULT_ROUTING }, breaker: true };
const store = { settings: () => settings, settingsFor: () => settings, threads: () => [], thread: () => undefined, provider: (id: string) => (id === 'claude' ? { id, kind: 'claude', name: 'Claude', enabled: true } : undefined), providers: () => [] };
Object.assign(globalThis, { __fake: { './store': store } });
route.init({ rows: () => [], judge: async () => '', log: () => undefined });

const MODEL = Object.fromEntries(TIERS.map((t) => [t, DEFAULT_ROUTING.tiers[t][0].split('::')[1]])) as Record<Tier, string>;
async function sorted(r: Row): Promise<{ got: Tier; want: Tier; why: string }> {
  const now = Date.now();
  const prev = r.prev && T[r.prev];
  const meta = { id: 't', title: '', provider: 'claude', model: MODEL[prev ?? 'hard'], effort: 'high', mode: 'ask', auto: true, createdAt: 0, updatedAt: 0, costUsd: 0, ...(prev ? { sessionId: 'x', route: { tier: prev, key: '', why: '', at: now - 2 * 3600_000 } } : {}) } as unknown as ThreadMeta;
  const p = await route.choose(meta, r.text, 0, now - (r.cold ? 2 * 3600_000 : 60_000));
  // Cheap first: what only looks hard starts on the everyday tier. Sticky: no step down while cached.
  let want: Tier = r.gold === 'h' && !r.prev && r.g !== 'asks for a strong model' ? 'normal' : T[r.gold];
  if (prev && !r.cold && rank(prev) > rank(want)) want = prev;
  return { got: p!.tier, want, why: p!.why };
}
async function score(rows: Row[]): Promise<{ right: number; small: number; missed: string[] }> {
  let right = 0;
  let small = 0;
  const missed: string[] = [];
  for (const r of rows) {
    const { got, want, why } = await sorted(r);
    if (got === want) right++;
    else missed.push(`${r.g}: ${JSON.stringify(r.text)} got ${got}, wanted ${want} (${why})`);
    if (rank(got) < rank(want)) small++;
  }
  if (process.env.KRYPT_SHOW_MISSED) console.log(missed.join('\n'));
  return { right, small, missed };
}

test('the corpus: at least 215 of 228', async (t) => {
  const s = await score(CORPUS);
  t.diagnostic(`${s.right} of ${CORPUS.length} right, ${s.small} too small`);
  assert.equal(CORPUS.length, 228);
  assert.ok(s.right >= 215, `${s.right}\n${s.missed.join('\n')}`);
});
test('messages it was not written against: at least 52 of 66', async (t) => {
  const s = await score(FRESH);
  t.diagnostic(`${s.right} of ${FRESH.length} right, ${s.small} too small`);
  assert.equal(FRESH.length, 66);
  assert.ok(s.right >= 52, `${s.right}\n${s.missed.join('\n')}`);
});
test('every prompt of the benchmark goes to the everyday model', async () => {
  const rows = (TASKS as Array<{ prompts?: unknown[] }>).flatMap((x) => (x.prompts ?? []).flatMap((p, i): Row[] => (typeof p === 'string' ? [{ gold: 'n', g: 'bench', text: p, ...(i ? { prev: 'n' as const, cold: true } : {}) }] : [])));
  assert.equal(rows.length, 34);
  assert.deepEqual((await score(rows)).missed, []);
});
