// Image generation: a thread's agent makes pictures with a ComfyUI server the person runs (github.com/comfyanonymous/ComfyUI),
// on this computer by default. Kip Agent installs nothing and starts nothing: it sends ComfyUI's own default
// text-to-image workflow to /prompt, waits for /history/<id>, reads the picture from /view and saves it in the
// thread's folder under generated/. The request shapes were read from ComfyUI's script_examples on 2026-12-15.
// The agent's prompt goes to that server and nowhere else. One picture at a time: a graphics card does one job well.
// KRYPT_COMFY_URL (development builds) points at a stand-in. No real ComfyUI has been tried.
import fs from 'node:fs';
import path from 'node:path';
import { nativeImage } from 'electron';
import { z } from 'zod';
import { KIP } from '../shared/types';
import * as mcphost from './mcphost';
import * as store from './store';
import { testEnv } from './testenv';

export const SERVER = 'images';
export const TOOLS = ['generate', 'models'].map((n) => `mcp__${SERVER}__${n}`);
export const READ_ONLY = [`mcp__${SERVER}__models`];
const WAIT_MS = 15 * 60_000;

export const mounted = (): boolean => !!store.settings().imageGen;

const INSTRUCTIONS =
  "Make pictures with the image model on the person's own ComfyUI server. generate takes a prompt (comma-separated descriptions work best with these models) and saves a PNG in this thread's folder under generated/. It can take from seconds to minutes. models lists the image models installed.";

let cwdOf: (tid: string) => string | null = () => null;
export function init(d: { cwdOf(tid: string): string | null }): void {
  cwdOf = d.cwdOf;
}

/** ComfyUI listens on 8188; its desktop app on 8000. */
const USUAL = ['http://127.0.0.1:8188', 'http://127.0.0.1:8000'];
let found: { url: string; at: number } | null = null;
const typed = (): string | null => {
  const t = testEnv('KRYPT_COMFY_URL');
  if (t) return t.replace(/\/+$/, '');
  const u = String(store.settings().imageGenUrl ?? '').trim();
  if (!u) return null;
  try {
    const p = new URL(u);
    return p.protocol === 'http:' || p.protocol === 'https:' ? u.replace(/\/+$/, '') : null;
  } catch {
    return null;
  }
};
const NOT_RUNNING = 'No ComfyUI server answered. Start ComfyUI and leave it running, or set its address under Plugins, Image generation.';

async function get(base: string, p: string, ms = 10_000): Promise<Response> {
  return fetch(`${base}${p}`, { signal: AbortSignal.timeout(ms) });
}
/** The server's address: the one the person typed, or whichever usual port answers. */
async function base(): Promise<string> {
  const t = typed();
  if (t) return t;
  if (found && Date.now() - found.at < 60_000) return found.url;
  for (const u of USUAL) {
    try {
      if ((await get(u, '/system_stats', 2500)).ok) {
        found = { url: u, at: Date.now() };
        return u;
      }
    } catch {
      // the next one
    }
  }
  throw new Error(NOT_RUNNING);
}

/** The image models (checkpoints) the server has. */
async function checkpoints(b: string): Promise<string[]> {
  const r = await get(b, '/object_info/CheckpointLoaderSimple');
  if (!r.ok) throw new Error(`ComfyUI answered ${r.status} when asked for its models.`);
  const j = (await r.json()) as { CheckpointLoaderSimple?: { input?: { required?: { ckpt_name?: unknown[] } } } };
  const spec = j.CheckpointLoaderSimple?.input?.required?.ckpt_name ?? [];
  // Older servers: [[names]]. Newer: ["COMBO", { options: [names] }].
  const list = Array.isArray(spec[0]) ? spec[0] : ((spec[1] as { options?: unknown[] } | undefined)?.options ?? []);
  return list.filter((x): x is string => typeof x === 'string' && x.length < 300).slice(0, 200);
}

/** For the Plugins tab. */
export async function check(): Promise<{ server: { ok: boolean; note: string }; models: string[] }> {
  try {
    const b = await base();
    const r = await get(b, '/system_stats', 5000);
    if (!r.ok) return { server: { ok: false, note: `ComfyUI answered ${r.status}.` }, models: [] };
    const j = (await r.json()) as { devices?: Array<{ name?: string; vram_total?: number }> };
    const d = j.devices?.[0];
    const card = d?.name ? ` ${String(d.name).replace(/[\x00-\x1f]/g, ' ').slice(0, 60)}${d.vram_total ? `, ${(d.vram_total / 1024 ** 3).toFixed(1)} GB of video memory` : ''}.` : '';
    return { server: { ok: true, note: `Answering at ${b}.${card}` }, models: await checkpoints(b).catch(() => []) };
  } catch (e) {
    return { server: { ok: false, note: (e as Error).message }, models: [] };
  }
}

type Result = { content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }>; isError?: boolean };
const text = (t: string): Result => ({ content: [{ type: 'text', text: t }] });
const fail = (t: string): Result => ({ content: [{ type: 'text', text: t }], isError: true });
const side = (n: number | undefined, d: number): number => Math.min(1536, Math.max(256, Math.round((n ?? d) / 8) * 8));

let busy = false;

type Reg = (name: string, cfg: { description: string; inputSchema?: z.ZodRawShape; annotations?: { readOnlyHint?: boolean } }, cb: (a: any) => Promise<Result>) => void; // eslint-disable-line @typescript-eslint/no-explicit-any

function defineTools(tid: string, register: Reg): void {
  const guard = async (work: () => Promise<Result>): Promise<Result> => {
    if (!mounted()) return fail('Image generation is off.');
    try {
      return await work();
    } catch (e) {
      const m = (e as Error).message;
      return fail(/fetch failed|ECONNREFUSED|aborted|timeout/i.test(m) ? NOT_RUNNING : m);
    }
  };

  register('models', { description: "The image models installed on the person's ComfyUI server.", annotations: { readOnlyHint: true } }, async () =>
    guard(async () => {
      const list = await checkpoints(await base());
      const pick = store.settings().imageGenModel;
      return text(list.length ? `${list.length} image models${pick && list.includes(pick) ? ` (the person picked ${pick})` : ''}:\n${list.join('\n')}` : 'ComfyUI has no image model yet. The person adds one to its models/checkpoints folder.');
    }),
  );

  register(
    'generate',
    {
      description: "Make one picture from a description and save it as a PNG in this thread's folder under generated/. Can take from seconds to several minutes.",
      inputSchema: {
        prompt: z.string().min(1).max(2000).describe('What the picture shows. Comma-separated descriptions work best.'),
        negative: z.string().max(1000).optional().describe('What to keep out of it'),
        width: z.number().optional(),
        height: z.number().optional(),
        seed: z.number().int().min(0).optional().describe('The same seed and prompt give the same picture'),
        name: z.string().max(60).optional().describe('A file name without its ending'),
      },
    },
    async (a: { prompt: string; negative?: string; width?: number; height?: number; seed?: number; name?: string }) =>
      guard(async () => {
        const cwd = cwdOf(tid);
        if (!cwd) return fail("This thread's folder is gone.");
        if (busy) return fail('Another picture is being made. Wait for it, then try again.');
        busy = true;
        try {
          const s = store.settings();
          const b = await base();
          const list = await checkpoints(b);
          if (!list.length) return fail('ComfyUI has no image model yet. The person adds one to its models/checkpoints folder.');
          const model = s.imageGenModel && list.includes(s.imageGenModel) ? s.imageGenModel : list[0];
          const size = [512, 768, 1024].includes(Number(s.imageGenSize)) ? Number(s.imageGenSize) : 512;
          const w = side(a.width, size);
          const h = side(a.height, size);
          const steps = Math.min(60, Math.max(4, Math.round(Number(s.imageGenSteps)) || 20));
          const seed = a.seed ?? Math.floor(Math.random() * 2 ** 32);
          // ComfyUI's own default workflow (script_examples/basic_api_example.py).
          const flow = {
            '3': { class_type: 'KSampler', inputs: { cfg: 7, denoise: 1, latent_image: ['5', 0], model: ['4', 0], negative: ['7', 0], positive: ['6', 0], sampler_name: 'euler', scheduler: 'normal', seed, steps } },
            '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: model } },
            '5': { class_type: 'EmptyLatentImage', inputs: { batch_size: 1, height: h, width: w } },
            '6': { class_type: 'CLIPTextEncode', inputs: { clip: ['4', 1], text: a.prompt } },
            '7': { class_type: 'CLIPTextEncode', inputs: { clip: ['4', 1], text: a.negative ?? '' } },
            '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
            '9': { class_type: 'SaveImage', inputs: { filename_prefix: 'krypt', images: ['8', 0] } },
          };
          const sent = await fetch(`${b}/prompt`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: flow }), signal: AbortSignal.timeout(30_000) });
          const said = (await sent.json().catch(() => ({}))) as { prompt_id?: string; error?: { message?: string } | string; node_errors?: Record<string, unknown> };
          if (!sent.ok || !said.prompt_id) {
            const why = typeof said.error === 'string' ? said.error : said.error?.message;
            return fail(`ComfyUI refused the request (${sent.status}): ${String(why ?? JSON.stringify(said.node_errors ?? {})).slice(0, 300)}`);
          }
          const id = said.prompt_id;
          const t0 = Date.now();
          let out: { filename: string; subfolder: string; type: string } | null = null;
          for (;;) {
            await new Promise((r) => setTimeout(r, 1500));
            if (!mounted()) return fail('Image generation was turned off.');
            const hr = await get(b, `/history/${encodeURIComponent(id)}`);
            const hist = ((await hr.json().catch(() => ({}))) as Record<string, { outputs?: Record<string, { images?: Array<{ filename: string; subfolder: string; type: string }> }>; status?: { status_str?: string; completed?: boolean; messages?: unknown[] } }>)[id];
            if (hist) {
              out = Object.values(hist.outputs ?? {}).flatMap((o) => o.images ?? [])[0] ?? null;
              if (out) break;
              if (hist.status?.status_str === 'error' || hist.status?.completed) return fail(`ComfyUI could not make the picture: ${JSON.stringify(hist.status?.messages ?? hist.status ?? '').slice(0, 300)}`);
            }
            if (Date.now() - t0 > WAIT_MS) return fail('ComfyUI is still working after 15 minutes. The picture may yet appear in its own output folder.');
          }
          const q = new URLSearchParams({ filename: String(out.filename), subfolder: String(out.subfolder ?? ''), type: String(out.type ?? 'output') });
          const pic = await get(b, `/view?${q.toString()}`, 60_000);
          if (!pic.ok) return fail(`ComfyUI made the picture but would not hand it over (${pic.status}).`);
          const bytes = Buffer.from(await pic.arrayBuffer());
          const img = nativeImage.createFromBuffer(bytes);
          if (img.isEmpty() || bytes.length > 64 * 1024 * 1024) return fail('ComfyUI sent something that is not a picture.');
          // Saved inside the thread's folder, never over a file that is there.
          const dir = path.join(cwd, 'generated');
          fs.mkdirSync(dir, { recursive: true });
          const stem = (a.name ?? a.prompt).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'picture';
          let file = path.join(dir, `${stem}.png`);
          for (let n = 2; fs.existsSync(file); n++) file = path.join(dir, `${stem}-${n}.png`);
          fs.writeFileSync(file, img.toPNG());
          const full = img.getSize();
          const small = Math.max(full.width, full.height) > 768 ? img.resize(full.width >= full.height ? { width: 768 } : { height: 768 }) : img;
          return {
            content: [
              { type: 'text', text: `Saved generated/${path.basename(file)} (${full.width} by ${full.height}, model ${model}, seed ${seed}, ${Math.round((Date.now() - t0) / 1000)} s).` },
              { type: 'image', data: small.toJPEG(80).toString('base64'), mimeType: 'image/jpeg' },
            ],
          };
        } finally {
          busy = false;
        }
      }),
  );
}

type Sdk = typeof import('@anthropic-ai/claude-agent-sdk');
/** In process, for Claude Code threads. */
export function sdkServer(sdk: Sdk, tid: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tools: any[] = [];
  defineTools(tid, (name, cfg, cb) => void tools.push(sdk.tool(name, cfg.description, cfg.inputSchema ?? {}, cb, cfg.annotations ? { annotations: cfg.annotations } : undefined)));
  return sdk.createSdkMcpServer({ name: SERVER, version: '1.0.0', instructions: INSTRUCTIONS, alwaysLoad: true, tools });
}

// Over http, for ACP agents: such an agent asks for permission its own way.
const host = mcphost.threadHost({ name: 'krypt-images', instructions: INSTRUCTIONS, on: mounted, define: defineTools });
export const warm = host.warm;
export const endRun = host.endRun;
export const stop = host.stop;
/** Never for Kip. */
export function forAcp(tid: string): mcphost.AcpServer | null {
  const t = store.thread(tid);
  if (!t || t.projectId === KIP) return null;
  return host.forAcp(tid, SERVER);
}
