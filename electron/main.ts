import { DesktopThreadObserver } from "./desktop-thread-observer";
import { app, BrowserWindow, ipcMain, dialog, shell, Menu, nativeImage } from "electron";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { CodexClient, findCodex } from "./codex";
import { Office } from "./office";
import { ConversationFeed, officeView } from "./office-view";
import { openLink } from "./open-link";
import type { OfficeProgress, Snapshot, UsageSnapshot } from "./types";

// Only isolated test launches opt in; normal Office windows keep their behavior.
const backgroundTest = process.env.PIXEL_OFFICE_TEST_BACKGROUND === '1' && !!process.env.PIXEL_OFFICE_DATA;
const windows = process.platform === "win32";
if (backgroundTest && process.platform === 'darwin') app.setActivationPolicy('prohibited');
app.setName("Pixel Office");
if (windows) app.setAppUserModelId("local.pixel-office.desktop");
else app.setAboutPanelOptions({
  applicationName: "Pixel Office",
  applicationVersion: app.getVersion(),
  copyright: "A little office for your Codex development team",
});
if (process.env.PIXEL_OFFICE_DATA)
  app.setPath("userData", process.env.PIXEL_OFFICE_DATA);
let window: BrowserWindow | null = null;
let office: Office;
let client: CodexClient;
let connecting = false;
let quitting = false;
const conversation = new ConversationFeed();
const messages = (id: string) =>
  (office.state.members.find(member => member.id === id) ||
   office.state.archives.find(member => member.id === id))?.messages || [];
function sendConversation(updatedIds?: ReadonlySet<string>) {
  const patch = conversation.update(messages, updatedIds);
  if (patch) window?.webContents.send("office:conversation", patch);
}
function checkRoutines() {
  if (!connecting && !quitting)
    void office.runDueRoutines().catch(error => console.error("Office routine scheduler:", error.message));
}

async function connect() {
  if (connecting || office.isBusy())
    throw new Error("진행 중인 연결 또는 업무가 끝난 후 다시 연결해 주세요.");
  connecting = true;
  office.connection = {
    ...office.connection,
    status: "connecting",
    error: undefined,
  };
  office.publish();
  office.resetSessionConnection();
  client.stop();
  try {
    const binary = await findCodex(office.state.codexPath);
    await client.start(binary);
    await office.connectInfo(binary);
    void office.observeExternalSessions().catch(e => console.error("Session observer:", e.message));
  } catch (e) {
    office.connection = {
      ...office.connection,
      status: "error",
      error: (e as Error).message,
    };
    office.publish();
  } finally {
    connecting = false;
    checkRoutines();
  }
}

function handle(channel: string, callback: (...args: any[]) => any) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!window || event.sender !== window.webContents)
      return { ok: false, error: "허용되지 않은 요청" };
    try {
      return { ok: true, value: await callback(...args) };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  });
}

async function createWindow() {
  window = new BrowserWindow({
    show: !backgroundTest,
    focusable: !backgroundTest,
    skipTaskbar: backgroundTest,
    paintWhenInitiallyHidden: true,
    width: 1510,
    height: 980,
    minWidth: 640,
    minHeight: 540,
    title: "Pixel Office",
    ...(windows ? {
      titleBarStyle: "hidden" as const,
      titleBarOverlay: { color: "#f8fafa", symbolColor: "#24363a", height: 52 },
      autoHideMenuBar: true,
      icon: path.join(app.getAppPath(), "assets", "icon.png"),
    } : { titleBarStyle: "hiddenInset" as const, trafficLightPosition: { x: 20, y: 18 } }),
    backgroundColor: "#f7f7f2",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: !backgroundTest,
    },
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    const current = window?.webContents.getURL();
    if (url.split("#")[0] !== current?.split("#")[0]) event.preventDefault();
  });
  window.on("close", async (event) => {
    if (!quitting && office.isBusy()) {
      event.preventDefault();
      const { response } = await dialog.showMessageBox(window!, {
        type: "question",
        message: "진행 중인 업무를 중지하고 종료할까요?",
        detail:
          "대화 기록은 저장됩니다. 다시 실행하면 중단된 작업을 확인할 수 있습니다.",
        buttons: ["계속 작업", "업무 중지 후 종료"],
        defaultId: 0,
        cancelId: 0,
      });
      if (response === 1) {
        quitting = true;
        app.quit();
      }
    }
  });
  window.on("closed", () => {
    conversation.clear();
    window = null;
  });
  if (process.env.PIXEL_OFFICE_DEV)
    await window.loadURL("http://127.0.0.1:5173");
  else await window.loadFile(path.join(__dirname, "../dist/index.html"));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (backgroundTest) return;
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.whenReady().then(async () => {
    client = new CodexClient();
    const localPackage = require(path.join(app.getAppPath(), "package.json"));
    const dataDir = app.getPath("userData");
    const defaultProject = localPackage.portableBuild ? path.join(dataDir, "workspace")
      : localPackage.officeProject || app.getAppPath();
    if (localPackage.portableBuild) mkdirSync(defaultProject, { recursive: true });
    office = new Office(dataDir, client, undefined, defaultProject);
    office.startSessionObserver(new DesktopThreadObserver(process.env.PIXEL_OFFICE_DESKTOP_IPC));
    office.on("change", (snapshot: Snapshot) => {
      window?.webContents.send("office:view-changed", officeView(snapshot));
      sendConversation();
    });
    office.on("stream", (progress: OfficeProgress) => {
      window?.webContents.send("office:progress", progress);
      sendConversation(new Set(progress.map(item => item.id)));
    });
    office.on("usage", (usage: UsageSnapshot) => window?.webContents.send("office:usage", usage));
    handle("office:view", () => officeView(office.snapshot()));
    handle("office:watchConversation", (id, token) => conversation.open(id, token, messages(id)));
    handle("office:unwatchConversation", token => conversation.close(token));
    handle("office:readConversation", id => messages(id));
    handle("office:readHandoff", id => office.getHandoff(id));
    handle("office:snapshot", () => office.snapshot());
    handle("office:folder", async () => {
      const result = await dialog.showOpenDialog(window!, {
        title: "부서의 프로젝트 폴더 선택",
        properties: ["openDirectory", "createDirectory"],
      });
      return result.canceled ? null : result.filePaths[0];
    });
    handle("office:chooseHandoff", async () => {
      const result = await dialog.showOpenDialog(window!, {
        title: "신입이 읽을 인수인계 문서 선택 (선택 사항)",
        properties: ["openFile"],
        filters: [{ name: "인수인계 문서", extensions: ["md", "markdown", "txt"] }],
      });
      return result.canceled ? null : office.readHandoff(result.filePaths[0]);
    });
    handle("office:setWorkspaceLayout", layout => office.setWorkspaceLayout(layout));
    handle("office:setChatSize", (id, size) => office.setChatSize(id, size));
    handle("office:adjustChatTextSize", step => office.adjustChatTextSize(step));
    handle("office:createDepartment", (name, folder) =>
      office.createDepartment(name, folder),
    );
    handle("office:updateDepartment", (id, name, folder) =>
      office.updateDepartment(id, name, folder),
    );
    handle("office:deleteDepartment", (id) => office.deleteDepartment(id));
    handle("office:setErinNote", (text) => office.setErinNote(text));
    handle('office:setSharedNote',(text,base)=>office.setSharedNote(text,base));
    handle('office:hireLoungeGuard',appearance=>office.hireLoungeGuard(appearance));
    handle('office:setLoungeGuardLocation',(id,point)=>office.setLoungeGuardLocation(id,point));
    handle('office:acknowledgeLoungeCompletions',ids=>office.acknowledgeLoungeCompletions(ids));
    handle('office:setComposerHeight',(id,height)=>office.setComposerHeight(id,height));
    handle('office:setDeskBlockNames',(id,names,base)=>office.setDeskBlockNames(id,names,base));
    handle("office:setDepartmentNote", (id, text) =>
      office.setDepartmentNote(id, text),
    );
    handle("office:setOwnerAppearance", (id, appearance) =>
      office.setOwnerAppearance(id, appearance),
    );
    handle("office:setOwnerLocation", (id, point) =>
      office.setOwnerLocation(id, point),
    );
    handle(
      "office:hire",
      (departmentId, name, role, model, access, position, appearance, handoffPath, reasoningEffort, requestedSeat, roleProfileId) =>
        office.hire(
          departmentId,
          name,
          role,
          model,
          access,
          position,
          appearance,
          handoffPath,
          reasoningEffort,
          requestedSeat,
          roleProfileId,
        ),
    );
    handle("office:appointManager", id => office.appointManager(id));
    handle("office:setManagerRole", (id, role, roleProfileId) => office.setManagerRole(id, role, roleProfileId));
    handle("office:setModel", (id, model) => office.setModel(id, model));
    handle("office:setReasoningEffort", (id, effort) => office.setReasoningEffort(id, effort));
    handle("office:setAccess", (id, access) => office.setAccess(id, access));
    handle("office:refreshUsage", () => office.refreshUsage());
    // Long tasks are acknowledged immediately; progress and errors arrive in state updates.
    handle("office:startTeam", (id, threshold, request) => office.startTeam(id, threshold, request));
    handle("office:instructTeam", (id, text) => office.instructTeam(id, text));
    handle("office:stopTeam", id => office.stopTeam(id));
    handle("office:startVenture", request => office.startVenture(request));
    handle("office:stopVenture", id => office.stopVenture(id));
    handle("office:roleProfiles", () => office.roleProfiles());
    handle("office:saveRoleProfile", (id, text, base) => office.saveRoleProfile(id, text, base));
    handle("office:readDepartmentTodo", id => office.readDepartmentTodo(id));
    handle("office:readDepartmentGuidelines", id => office.readDepartmentGuidelines(id));
    handle("office:saveDepartmentGuidelines", (id, text, base) => office.saveDepartmentGuidelines(id, text, base));
    handle("office:readAccountantGuidelines", () => office.readAccountantGuidelines());
    handle("office:saveAccountantGuidelines", (text, base) => office.saveAccountantGuidelines(text, base));
    handle("office:saveDepartmentTodo", (id, text, base) => office.saveDepartmentTodo(id, text, base));
    handle("office:readWorkLog", (id, logId) => office.readWorkLog(id, logId));
    handle("office:readWorkLogs", (id, logIds) => office.readWorkLogs(id, logIds));
    handle("office:acknowledgeWorkResults", (id, resultIds) => office.acknowledgeWorkResults(id, resultIds));
    handle("office:importAttachments", (id, files) => office.importAttachments(id,files,data=>{
      const image=nativeImage.createFromBuffer(data);
      if (image.isEmpty()) throw new Error('이미지를 읽을 수 없습니다. PNG, JPEG, WebP 또는 GIF 파일을 확인해 주세요.');
      const size=image.getSize(),scale=Math.min(1,240/size.width,160/size.height);
      return 'data:image/jpeg;base64,'+image.resize({width:Math.max(1,Math.round(size.width*scale)),height:Math.max(1,Math.round(size.height*scale))}).toJPEG(70).toString('base64');
    }));
    handle("office:revealAttachment", id => shell.showItemInFolder(office.attachment(id).path));
    handle("office:openLink", (href, baseDirectory) => openLink(shell, href, baseDirectory));
    handle("office:queueMessage", (id, text, queuedId, attachments) => office.queueMessage(id, text, queuedId, attachments));
    handle("office:saveRoutine", (id, settings, routineId) => office.saveRoutine(id, settings, routineId));
    handle("office:deleteRoutine", (id, routineId) => office.deleteRoutine(id, routineId));
    handle("office:send", async (id, text, attachments) => {
      await office.checkMemberConnection(id);
      const m = office.member(id);
      if (office.connection.status !== "connected")
        throw new Error("Codex 연결을 확인해 주세요.");
      if (m.ventureMeetingId) throw new Error("신사업 발굴 회의에 참여 중입니다.");
      if (m.teamRunId)throw new Error("팀 업무 참여 중입니다. 팀 업무 설정에서 중지해 주세요.");
      if (!["idle", "error"].includes(m.status))
        throw new Error("진행 중인 업무를 먼저 마쳐 주세요.");
      office.validateMessage(id,text,attachments);
      void office
        .send(id, text, undefined, attachments)
        .catch((e) => console.error("Office turn:", e.message));
    });
    handle("office:takeVacation", (id) => {
      const m = office.member(id);
      if (office.connection.status !== "connected")
        throw new Error("Codex 연결을 확인해 주세요.");
      if (m.ventureMeetingId) throw new Error("신사업 발굴 회의에 참여 중입니다.");
      if (m.teamRunId)throw new Error("팀 업무 참여 중입니다. 팀 업무 설정에서 중지해 주세요.");
      if (!["idle", "error"].includes(m.status))
        throw new Error("진행 중인 업무를 먼저 마쳐 주세요.");
      void office
        .takeVacation(id)
        .catch((e) => console.error("Office vacation:", e.message));
    });
    handle("office:linkErin", (threadId, project, messages) =>
      office.linkErin(threadId, project, messages),
    );
    handle("office:enterDepartment", (id) => office.enterDepartment(id));
    handle("office:dismiss", (id) => {
      const m = office.member(id);
      if (office.connection.status !== "connected")
        throw new Error("Codex 연결을 확인해 주세요.");
      if (m.ventureMeetingId) throw new Error("신사업 발굴 회의에 참여 중입니다.");
      if (m.teamRunId)throw new Error("팀 업무 참여 중입니다. 팀 업무 설정에서 중지해 주세요.");
      if (!["idle", "error"].includes(m.status))
        throw new Error("진행 중인 업무를 먼저 마쳐 주세요.");
      void office
        .dismiss(id)
        .catch((e) => console.error("Office dismissal:", e.message));
    });
    handle("office:interrupt", (id) => office.interrupt(id));
    handle("office:answerUserQuestion", (id, answers) => office.answerUserQuestion(id, answers));
    handle("office:approve", (id, accept) => office.approve(id, accept));
    handle("office:connect", connect);
    handle("office:chooseCodex", async () => {
      const result = await dialog.showOpenDialog(window!, {
        title: "Codex CLI 실행 파일 선택",
        properties: ["openFile", "showHiddenFiles"],
        ...(windows ? { filters: [{ name: "Codex 실행 파일", extensions: ["exe"] }] } : {}),
      });
      if (result.canceled) return;
      office.state.codexPath = result.filePaths[0];
      office.publish();
      await connect();
    });
    handle("office:setOfficeProject", folder => office.setOfficeProject(folder));
    handle("office:openProject", (id) =>
      shell.openPath(office.department(id).projectPath),
    );
    handle("office:openHandoff", (id) => {
      shell.showItemInFolder(office.getHandoff(id).path);
    });
    handle("office:updateHandoff", (id) => {
      const m = office.member(id);
      if (office.connection.status !== "connected") throw new Error("Codex 연결을 확인해 주세요.");
      if (m.journey || !["idle", "error"].includes(m.status)) throw new Error("업무가 끝난 뒤 인수인계를 작성해 주세요.");
      void office.updateHandoff(id).catch(e => console.error("Office handoff:", e.message));
    });
    handle("office:deleteHandoff", (id) => office.deleteHandoff(id, file => shell.trashItem(file)));
    handle("office:openData", () => shell.openPath(office.dataDir));
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: "Pixel Office",
          submenu: [
            ...(windows ? [{ label: "Pixel Office 정보", click: () => {
              if (window) void dialog.showMessageBox(window, { message: "Pixel Office", detail: app.getVersion() });
            } }] : [{ role: "about" as const }, { type: "separator" as const },
              { role: "hide" as const }, { role: "hideOthers" as const }, { role: "unhide" as const }]),
            { type: "separator" },
            { role: "quit" },
          ],
        },
        {
          label: "편집",
          submenu: [
            { role: "undo" },
            { role: "redo" },
            { type: "separator" },
            { role: "cut" },
            { role: "copy" },
            { role: "paste" },
            { role: "selectAll" },
          ],
        },
        {
          label: "보기",
          submenu: [
            { role: "reload" },
            { role: "toggleDevTools" },
            { role: "resetZoom" },
            { role: "zoomIn" },
            { role: "zoomOut" },
            { role: "togglefullscreen" },
          ],
        },
        {
          label: "윈도우",
          submenu: windows ? [{ role: "minimize" }, { role: "togglefullscreen" }]
            : [{ role: "minimize" }, { role: "zoom" }, { role: "front" }],
        },
      ]),
    );
    await createWindow();
    void connect();
    const routinePoll = setInterval(checkRoutines, 1000);
    routinePoll.unref();
    app.once("will-quit", () => clearInterval(routinePoll));
    const sessionPoll = setInterval(() => void office.observeExternalSessions().catch(e => console.error("Session observer:", e.message)), 5000);
    sessionPoll.unref();
    const usagePoll = setInterval(() => void office.refreshUsage(), 60000);
    usagePoll.unref();
    app.on("browser-window-focus", () => {
      if (Date.now() - (office.usage.snapshot.updatedAt || 0) > 5000)
        void office.refreshUsage();
    });
    app.on("activate", () => {
      if (backgroundTest) return;
      if (!window) void createWindow();
    });
  });
  app.on("window-all-closed", () => app.quit());
  app.on("will-quit", () => {
    office?.stopSessionObserver();
    office?.save();
    client?.stop();
  });
}
