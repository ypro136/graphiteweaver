#!/usr/bin/env node
/**
 * Build-breaking contract drift check (Constitution VI).
 *
 * The shared JSON schemas are the source of truth. Their copies in
 * specs/.../contracts must be byte-for-byte JSON-equal, and the protocol
 * schema enum must match the TypeScript ProtocolMessageTypeValues.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shared = path.join(root, 'packages/shared/src/schemas');
const contracts = path.join(root, 'specs/001-phase1-harness-implementation/contracts');

const files = ['graph-schema.json', 'config-schema.json', 'protocol-messages.json', 'cli-commands.json'];
let failed = false;

const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const canonical = value => JSON.stringify(value, Object.keys(value).sort());

for (const file of files) {
  const a = read(path.join(shared, file));
  const b = read(path.join(contracts, file));
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    console.error(`[contracts] drift: packages/shared/src/schemas/${file} != contracts/${file}`);
    failed = true;
  }
}

// Protocol enum vs TypeScript constants.
const protocolTs = fs.readFileSync(path.join(root, 'packages/shared/src/types/protocol.ts'), 'utf8');
const section = protocolTs.slice(protocolTs.indexOf('ProtocolMessageTypeValues = {'));
const actual = [...section.matchAll(/'([a-z:_]+)'\s+as ProtocolMessageType/g)].map(m => m[1]).sort();
const schema = read(path.join(shared, 'protocol-messages.json'));
const declared = [...schema.properties.type.enum].sort();
if (JSON.stringify(actual) !== JSON.stringify(declared)) {
  console.error('[contracts] drift: ProtocolMessageTypeValues does not match protocol-messages.json');
  const missing = actual.filter(v => !declared.includes(v));
  const extra = declared.filter(v => !actual.includes(v));
  if (missing.length) console.error('  missing in schema:', missing.join(', '));
  if (extra.length) console.error('  extra in schema:', extra.join(', '));
  failed = true;
}

if (failed) process.exit(1);
console.log('[contracts] shared schemas, contract copies and protocol enum are in sync');

// ---------------------------------------------------------------------------
// Python mirrors: config models and node ports (Constitution VI).
// ---------------------------------------------------------------------------
const toSnake = value => value.replace(/[A-Z]/g, match => `_${match.toLowerCase()}`);

function pythonConfigFields(className) {
  const source = fs.readFileSync(
    path.join(root, 'packages/backend/src/harness/config/schema.py'),
    'utf8'
  );
  const start = source.indexOf(`class ${className}(BaseModel):`);
  if (start === -1) return [];
  const rest = source.slice(start + `class ${className}(BaseModel):`.length);
  const end = rest.search(/\nclass |\n# |\nfrom /);
  const body = end === -1 ? rest : rest.slice(0, end);
  return [...body.matchAll(/^\s{4}(\w+)\s*:/gm)].map(match => match[1]);
}

const pythonConfigSections = {
  HarnessConfig: null,
  BudgetConfig: 'budgets',
  ExecutionConfig: 'execution',
  LoopBreakersConfig: 'loop_breakers',
  HistoryConfig: 'history',
  HitlConfig: 'hitl',
  PermissionRule: 'permission_rule',
};

for (const [className, definition] of Object.entries(pythonConfigSections)) {
  const pythonFields = new Set(pythonConfigFields(className).map(toSnake));
  const schemaFields =
    definition === null
      ? new Set(Object.keys(schemaProperties()).map(toSnake))
      : new Set(
          Object.keys(read(path.join(shared, 'config-schema.json')).definitions[definition].properties).map(
            toSnake
          )
        );
  const missing = [...schemaFields].filter(field => !pythonFields.has(field));
  const extra = [...pythonFields].filter(field => !schemaFields.has(field));
  // ExecutionState/reducer-only fields are not expected; these classes mirror config.
  if (missing.length || extra.length) {
    console.error(
      `[contracts] Python ${className} drift: missing=${missing.join(',') || '-'} extra=${extra.join(',') || '-'}`
    );
    failed = true;
  }
}

function schemaProperties() {
  return read(path.join(shared, 'config-schema.json')).properties;
}

function parseTsPorts() {
  const source = fs.readFileSync(path.join(root, 'packages/shared/src/types/nodes.ts'), 'utf8');
  // Base ports live in `BASE_NODE_PORTS`; condition variants are derived and the
  // Python mirror stores only the base ports.
  const block = source.slice(source.indexOf('const BASE_NODE_PORTS'));
  const pieces = block.split(/\n  (?='?[a-z][a-z0-9-]*'?: \{)/).slice(1);
  const intervals = pieces.slice(0, 0);
  void intervals;
  const result = {};
  for (const piece of pieces) {
    const keyMatch = piece.match(/^'?([a-z][a-z0-9-]*)'?: \{/);
    if (!keyMatch) continue;
    const key = keyMatch[1];
    const inputsStart = piece.indexOf('inputs:');
    const outputsStart = piece.indexOf('outputs:');
    if (inputsStart === -1 || outputsStart === -1) continue;
    const inputsText = piece.slice(inputsStart, outputsStart);
    const outputsText = piece.slice(outputsStart);
    const parse = text =>
      [...text.matchAll(/\{[^}]*id:\s*'([^']+)'[^}]*type:\s*'([^']+)'/g)].map(m => [m[1], m[2]]);
    result[key] = { inputs: parse(inputsText), outputs: parse(outputsText) };
  }
  return result;
}

function parsePythonPorts() {
  const source = fs.readFileSync(
    path.join(root, 'packages/backend/src/harness/graph/ports.py'),
    'utf8'
  );
  const block = source.slice(source.indexOf('NODE_PORTS:'), source.indexOf('def are_types_compatible'));
  const result = {};
  for (const part of block.split('\n    "').slice(1)) {
    const key = part.slice(0, part.indexOf('"'));
    const arrays = [...part.matchAll(/\[([\s\S]*?)\]/g)].map(m =>
      [...m[1].matchAll(/\("([^"]+)", "([^"]+)"\)/g)].map(pair => [pair[1], pair[2]])
    );
    result[key] = { inputs: arrays[0] || [], outputs: arrays[1] || [] };
  }
  return result;
}

const tsPorts = parseTsPorts();
const pyPorts = parsePythonPorts();
const normalizePorts = ports =>
  Object.fromEntries(
    Object.keys(ports)
      .sort()
      .map(key => [key, ports[key]])
  );
if (JSON.stringify(normalizePorts(tsPorts)) !== JSON.stringify(normalizePorts(pyPorts))) {
  console.error('[contracts] node port drift between shared NODE_PORTS and backend ports.py');
  const keys = new Set([...Object.keys(tsPorts), ...Object.keys(pyPorts)]);
  for (const key of keys) {
    if (JSON.stringify(tsPorts[key]) !== JSON.stringify(pyPorts[key])) {
      console.error(`  ${key}: ts=${JSON.stringify(tsPorts[key])} py=${JSON.stringify(pyPorts[key])}`);
    }
  }
  failed = true;
}

if (failed) process.exit(1);
console.log('[contracts] Python config models and node ports match the shared schemas');

// ---------------------------------------------------------------------------
// Protocol payloads and graph schema vs Python mirrors.
// ---------------------------------------------------------------------------
function pythonClassFields(file, className) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const start = source.indexOf(`class ${className}(BaseModel):`);
  if (start === -1) return null;
  const rest = source.slice(start + `class ${className}(BaseModel):`.length);
  const end = rest.search(/\nclass |\n# |\nAnyPayload|$/);
  const body = end === -1 ? rest : rest.slice(0, end);
  return [...body.matchAll(/^\s{4}(\w+)\s*:/gm)].map(match => toSnake(match[1]));
}

const protocolDefinitions = read(path.join(shared, 'protocol-messages.json')).definitions;
for (const [definition, schema] of Object.entries(protocolDefinitions)) {
  const className = definition.charAt(0).toUpperCase() + definition.slice(1);
  const pythonFields = pythonClassFields('packages/backend/src/harness/protocol/messages.py', className);
  if (pythonFields === null) continue; // client-only models
  const schemaFields = Object.keys(schema.properties || {}).map(toSnake);
  const missing = schemaFields.filter(field => !pythonFields.includes(field));
  const extra = pythonFields.filter(field => !schemaFields.includes(field));
  if (missing.length || extra.length) {
    console.error(
      `[contracts] protocol ${className} drift: missing=${missing.join(',') || '-'} extra=${extra.join(',') || '-'}`
    );
    failed = true;
  }
}

const graphSchema = read(path.join(shared, 'graph-schema.json'));
const graphPython = fs.readFileSync(
  path.join(root, 'packages/backend/src/harness/graph/schema.py'),
  'utf8'
);
const graphMappings = [
  [null, 'GraphDefinition', Object.keys(graphSchema.properties)],
  ['node', 'GraphNode', null],
  ['edge', 'GraphEdge', null],
  ['metadata', 'GraphMetadata', null],
  ['viewport', 'Viewport', null],
  ['position', 'NodePosition', null],
];
for (const [definition, className, explicit] of graphMappings) {
  const start = graphPython.indexOf(`class ${className}(BaseModel):`);
  if (start === -1) {
    console.error(`[contracts] graph schema drift: missing Python class ${className}`);
    failed = true;
    continue;
  }
  const rest = graphPython.slice(start + `class ${className}(BaseModel):`.length);
  const end = rest.search(/\nclass |\n# |$/);
  const body = end === -1 ? rest : rest.slice(0, end);
  const pythonFields = [...body.matchAll(/^\s{4}(\w+)\s*:/gm)].map(m => toSnake(m[1]));
  const schemaFields = (explicit || Object.keys(graphSchema.definitions[definition].properties)).map(
    toSnake
  );
  const missing = schemaFields.filter(field => !pythonFields.includes(field));
  const extra = pythonFields.filter(field => !schemaFields.includes(field));
  if (missing.length || extra.length) {
    console.error(
      `[contracts] graph ${className} drift: missing=${missing.join(',') || '-'} extra=${extra.join(',') || '-'}`
    );
    failed = true;
  }
}

if (failed) process.exit(1);
console.log('[contracts] protocol payloads and graph schema match the Python mirrors');

// ---------------------------------------------------------------------------
// CLI command tree vs cli-commands.json (T715).
// ---------------------------------------------------------------------------
function parseCliCommands() {
  const dir = path.join(root, 'packages/cli/src/commands');
  const result = {};
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
    const source = fs.readFileSync(path.join(dir, file), 'utf8');
    const rootMatch = source.match(/export const (\w+Command) = new Command\('([^']+)'\)/);
    if (!rootMatch) continue;
    const name = rootMatch[2];
    const subs = [...source.matchAll(/new Command\('([^']+)'\)/g)]
      .map(match => match[1])
      .filter(sub => sub !== name);
    const options = [...source.matchAll(/\.option\('([^']+)'/g)]
      .map(match => match[1])
      .map(flags => flags.split(',').map(part => part.trim()).find(part => part.startsWith('--')))
      .filter(Boolean);
    result[name] = { subcommands: [...new Set(subs)], options: [...new Set(options)] };
  }
  return result;
}

const cliCommands = parseCliCommands();
const cliContract = read(path.join(shared, 'cli-commands.json')).properties.commands;
const contractByName = new Map(cliContract.map(command => [command.name, command]));
const missingCommands = Object.keys(cliCommands).filter(name => !contractByName.has(name));
const extraCommands = [...contractByName.keys()].filter(name => !(name in cliCommands));
if (missingCommands.length || extraCommands.length) {
  console.error(
    `[contracts] CLI command drift: not-in-contract=${missingCommands.join(',') || '-'} not-implemented=${extraCommands.join(',') || '-'}`
  );
  failed = true;
}
for (const [name, command] of Object.entries(cliCommands)) {
  const contract = contractByName.get(name);
  if (!contract) continue;
  const contractSubs = (contract.subcommands || []).map(sub => sub.name).sort();
  const actualSubs = [...command.subcommands].sort();
  if (JSON.stringify(contractSubs) !== JSON.stringify(actualSubs)) {
    console.error(
      `[contracts] CLI ${name} subcommand drift: contract=${contractSubs.join(',') || '-'} actual=${actualSubs.join(',') || '-'}`
    );
    failed = true;
  }
  if (contractSubs.length === 0 && contract.options) {
    const contractOptions = contract.options
      .map(option => option.flags.split(',').map(part => part.trim()).find(part => part.startsWith('--')))
      .filter(Boolean)
      .sort();
    const actualOptions = [...command.options].sort();
    if (JSON.stringify(contractOptions) !== JSON.stringify(actualOptions)) {
      console.error(
        `[contracts] CLI ${name} option drift: contract=${contractOptions.join(',') || '-'} actual=${actualOptions.join(',') || '-'}`
      );
      failed = true;
    }
  }
}

if (failed) process.exit(1);
console.log('[contracts] CLI command tree matches cli-commands.json');

// ---------------------------------------------------------------------------
// Backend protocol error codes vs the shared error catalog (T719).
// ---------------------------------------------------------------------------
function backendPythonFiles(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__pycache__') continue;
      files.push(...backendPythonFiles(full));
    } else if (entry.name.endsWith('.py')) {
      files.push(full);
    }
  }
  return files;
}

const backendCodes = new Set();
for (const file of backendPythonFiles(path.join(root, 'packages/backend/src/harness'))) {
  const source = fs.readFileSync(file, 'utf8');
  for (const match of source.matchAll(
    /(?:create_error_message|_send_error)\(\s*["']([A-Z_]+)["']/g
  )) {
    backendCodes.add(match[1]);
  }
}

const errorCatalog = fs.readFileSync(
  path.join(root, 'packages/shared/src/constants/error-codes.ts'),
  'utf8'
);
const unknownCodes = [...backendCodes].filter(
  code => !new RegExp(`^  ${code} = `, 'm').test(errorCatalog)
);
if (unknownCodes.length) {
  console.error(
    `[contracts] protocol error-code drift: backend emits codes missing from shared catalog: ${unknownCodes.join(',')}`
  );
  failed = true;
}
if (!backendCodes.has('INVALID_MESSAGE')) {
  console.error('[contracts] protocol error-code drift: backend never emits INVALID_MESSAGE');
  failed = true;
}

if (failed) process.exit(1);
console.log('[contracts] backend protocol error codes match the shared catalog');
