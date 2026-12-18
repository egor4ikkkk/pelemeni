const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const expected = source.match(/const CLOUD_URL = 'https:\/\/([a-z0-9]+)\.supabase\.co\//)?.[1];
const config = path.join(root, 'supabase', '.temp');
const references = [];
if (fs.existsSync(path.join(config, 'project-ref'))) references.push(fs.readFileSync(path.join(config, 'project-ref'), 'utf8').trim());
if (fs.existsSync(path.join(config, 'linked-project.json'))) references.push(JSON.parse(fs.readFileSync(path.join(config, 'linked-project.json'), 'utf8')).ref);
if (!expected || !references.length || references.some(ref => ref !== expected)) {
  console.error(`Deployment blocked. Check Supabase link against ${expected}.`);
  process.exitCode = 1;
} else console.log(`Supabase link matches ${expected}.`);
