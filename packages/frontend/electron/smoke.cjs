/**
 * Headless Electron end-to-end smoke test (run under xvfb in CI).
 *
 * Loads the built editor, then uses the renderer's Node integration to spawn
 * the backend daemon, load the project graph and execute core-flow over NDJSON.
 */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-smoke-'));
fs.mkdirSync(path.join(projectRoot, '.harness'), { recursive: true });
fs.copyFileSync(
  path.join(repoRoot, 'graphs', 'core-flow.json'),
  path.join(projectRoot, '.harness', 'graph.json')
);

process.env.HARNESS_BACKEND_PATH = path.join(repoRoot, 'packages', 'backend');
process.env.HARNESS_PROJECT_ROOT = projectRoot;
process.env.PYTHONPATH = `${process.env.HARNESS_BACKEND_PATH}/src`;

const timeout = setTimeout(() => {
  console.error('[smoke] timed out');
  app.exit(1);
}, 30000);

app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu');

app.whenReady().then(async () => {
  try {
    const window = new BrowserWindow({
      show: false,
      webPreferences: {
        nodeIntegration: true,
        contextIsolation: false,
        sandbox: false,
        additionalArguments: [
          `--harness-project-root=${projectRoot}`,
          `--harness-backend-path=${process.env.HARNESS_BACKEND_PATH}`,
        ],
      },
    });
    await window.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));

    const result = await window.webContents.executeJavaScript(`
      new Promise(resolve => {
        if (!document.getElementById('root')) return resolve('ERR:root-missing');
        const { spawn } = require('child_process');
        const daemon = spawn('python3', ['-m', 'harness.daemon', process.env.HARNESS_PROJECT_ROOT], {
          env: {
            ...process.env,
            PYTHONPATH: process.env.HARNESS_BACKEND_PATH + '/src',
          },
        });
        let buffer = '';
        let stage = 'health';
        const logs = [];
        const finish = value => { try { daemon.kill(); } catch {} resolve(value); };
        const send = payload => daemon.stdin.write(JSON.stringify(payload) + '\\n');

        daemon.stdout.on('data', data => {
          buffer += data.toString();
          let index;
          while ((index = buffer.indexOf('\\n')) !== -1) {
            const line = buffer.slice(0, index).trim();
            buffer = buffer.slice(index + 1);
            if (!line) continue;
            let message;
            try { message = JSON.parse(line); } catch { continue; }

            if (stage === 'health' && message.type === 'health:status') {
              stage = 'load';
              send({ id: 'smoke-load', protocolVersion: 1, type: 'graph:load', payload: {
                projectRoot: process.env.HARNESS_PROJECT_ROOT,
              }});
            } else if (stage === 'load' && message.type === 'graph:loaded') {
              stage = 'execute';
              send({ id: 'smoke-exec', protocolVersion: 1, type: 'graph:execute', payload: {
                graphId: message.payload.id,
                projectRoot: process.env.HARNESS_PROJECT_ROOT,
                initialVariables: { task: 'smoke' },
              }});
            } else if (stage === 'execute' && message.type === 'execution:log') {
              logs.push(message.payload.message);
            } else if (stage === 'execute' && message.type === 'graph:failed') {
              finish('ERR:graph-failed:' + JSON.stringify(message.payload.error || {}));
            } else if (stage === 'execute' && message.type === 'graph:completed') {
              finish(JSON.stringify(logs));
            }
          }
        });
        daemon.on('error', error => finish('ERR:' + error.message));
        setTimeout(() => finish('ERR:daemon-timeout'), 20000);
        send({ id: 'smoke-health', protocolVersion: 1, type: 'health:check', payload: {} });
      })
    `);

    let logs = [];
    try {
      logs = JSON.parse(result);
    } catch {
      console.error('[smoke] daemon/graph execution failed:', result);
      clearTimeout(timeout);
      app.exit(1);
      return;
    }

    const expected = [
      'prompt engineer(user prompt + Q&A)',
      'planner produced a plan',
      'reasoner reasoned',
      'coder called',
      'verification first fail',
      'reasoner reasoned',
      'coder called',
      'verification verified',
    ];
    if (JSON.stringify(logs) !== JSON.stringify(expected)) {
      console.error('[smoke] core-flow log mismatch:', logs);
      clearTimeout(timeout);
      app.exit(1);
      return;
    }

    console.log('[smoke] editor loaded; project graph loaded; core-flow executed');
    clearTimeout(timeout);
    fs.rmSync(projectRoot, { recursive: true, force: true });
    app.exit(0);
  } catch (error) {
    console.error('[smoke] failed:', error);
    clearTimeout(timeout);
    app.exit(1);
  }
});
