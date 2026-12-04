// Used by tools/check_web.py: runs web/js/engine.js on the check's cases and writes what it answers as JSON.
//   node tools/web_dump.mjs <engine.js> <cases.json> <out.json>
import { readFileSync, writeFileSync } from 'node:fs';

const [enginePath, casesPath, outPath] = process.argv.slice(2);
const source = readFileSync(enginePath, 'utf8');
// engine.js uses no other file, so it can be loaded on its own like this (no package.json needed).
const engine = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
const c = JSON.parse(readFileSync(casesPath, 'utf8'));

const out = {
  write_prompts: c.pairs.map(([mine, target]) => engine.writeSystemPrompt(mine, target)),
  read_prompts: c.pairs.map(([mine, target]) => engine.readSystemPrompt(mine, target)),
  user_messages: c.user_messages.map(([text, received]) => engine.writeUserMessage(text, received)),
  read_messages: c.read_messages.map(text => engine.readUserMessage(text)),
  schema: engine.WRITE_SCHEMA,
  models: engine.MODELS,
  fallback_beta: engine.FALLBACK_BETA,
  language_names: engine.LANGUAGE_NAMES,
  demo_sentence: engine.DEMO_SENTENCE,
  demo_read: engine.DEMO_READ,
  normalize: c.normalize.map(data => engine.normalize(data)),
  partial: c.partial.map(parts => engine.parsePartial(parts)),
  final: c.final.map(parts => engine.parseFinal(parts)),
  demo: c.demo.map(([text, quality]) => engine.demoAnswer(text, quality)),
  raw: c.raw.map(text => {
    try {
      return engine.parsePartialJSON(text);
    } catch {
      return 'ERROR';
    }
  }),
};
writeFileSync(outPath, JSON.stringify(out));
