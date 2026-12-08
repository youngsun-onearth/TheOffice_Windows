// All automated UI tests use this launcher, including packaged-app checks.
// Never activate a desktop window merely to exercise the renderer via CDP.
const playwright = require('playwright');
module.exports = {
  ...playwright,
  _electron: {
    launch(options) {
      if (!options?.env?.PIXEL_OFFICE_DATA) throw new Error('UI 검증에는 격리된 PIXEL_OFFICE_DATA 폴더가 필요합니다.');
      const env = {...options.env, PIXEL_OFFICE_TEST_BACKGROUND:'1'};
      delete env.ELECTRON_RUN_AS_NODE;
      return playwright._electron.launch({...options,env});
    },
  },
};
