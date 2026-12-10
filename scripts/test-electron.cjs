// All automated UI tests use this launcher, including packaged-app checks.
// Never activate a desktop window merely to exercise the renderer via CDP.
const playwright = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
module.exports = {
  ...playwright,
  _electron: {
    async launch(options) {
      if (!options?.env?.PIXEL_OFFICE_DATA) throw new Error('UI 검증에는 격리된 PIXEL_OFFICE_DATA 폴더가 필요합니다.');
      const env = {...options.env, PIXEL_OFFICE_TEST_BACKGROUND:'1'};
      delete env.ELECTRON_RUN_AS_NODE;
      // Unix shebang fixtures need an explicit Node interpreter on Windows.
      // Keep this adaptation in the test process, outside production discovery.
      let stub;
      if (process.platform === 'win32') {
        const config = path.join(env.PIXEL_OFFICE_DATA, 'office.json');
        if (fs.existsSync(config)) {
          const candidate = JSON.parse(fs.readFileSync(config, 'utf8')).codexPath;
          if (candidate && path.extname(candidate).toLowerCase() !== '.exe' && fs.existsSync(candidate) && fs.readFileSync(candidate, 'utf8').startsWith('#!/usr/bin/env node')) stub = candidate;
        }
        if (env.PIXEL_OFFICE_DESKTOP_IPC && !env.PIXEL_OFFICE_DESKTOP_IPC.startsWith('\\\\.\\pipe\\'))
          env.PIXEL_OFFICE_DESKTOP_IPC = '\\\\.\\pipe\\pixel-office-unused-' + process.pid + '-' + Date.now();
      }
      const application = await playwright._electron.launch({...options,env});
      // Failed tests must not wait forever on an invisible native quit prompt.
      await application.evaluate(({ dialog }) => {
        const show = dialog.showMessageBox.bind(dialog);
        dialog.showMessageBox = (...args) => args.at(-1)?.message === '진행 중인 업무를 중지하고 종료할까요?'
          ? Promise.resolve({response:1, checkboxChecked:false}) : show(...args);
      });
      if (stub) {
        try {
          await application.evaluate(({ app }, { stub, node }) => {
            const load = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json');
            const codex = load('./dist-electron/codex.js');
            const find = codex.findCodex, start = codex.CodexClient.prototype.start;
            codex.findCodex = async preferred => preferred === stub ? stub : find(preferred);
            codex.CodexClient.prototype.start = function(binary) {
              return binary === stub ? start.call(this, node, [stub, 'app-server', '--listen', 'stdio://']) : start.call(this, binary);
            };
          }, {stub, node:process.execPath});
          const page = await application.firstWindow();
          // The first automatic connect can finish while the fixture is being installed.
          // Retry only that transient overlap; do not hide an actual connection error.
          for (let attempt = 0; attempt < 100; attempt++) {
            const state = await page.evaluate(() => window.office.snapshot());
            if (state.connection.status === 'connected') break;
            if (state.connection.status !== 'connecting') {
              const busy = await page.evaluate(async () => {
                try { await window.office.connect(); return false; }
                catch (error) {
                  if (error.message.includes('진행 중인 연결')) return true;
                  throw error;
                }
              });
              if (!busy) break;
            }
            await page.waitForTimeout(50);
          }
        } catch (error) { await application.close(); throw error; }
      }
      if (process.platform === 'win32') {
        // Native hidden Windows surfaces can stop animation frames even with
        // backgroundThrottling disabled. Exercise animation logic without showing a window.
        const animateHidden = () => {
          window.requestAnimationFrame = callback => window.setTimeout(() => callback(performance.now()), 16);
          window.cancelAnimationFrame = handle => window.clearTimeout(handle);
        };
        await application.context().addInitScript(animateHidden);
        await (await application.firstWindow()).evaluate(animateHidden);
      }
      return application;
    },
  },
};
