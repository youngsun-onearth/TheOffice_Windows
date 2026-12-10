# Pixel Office · Windows x64

Codex CLI의 로그인과 대화 세션을 활용해 부서·팀원에게 업무를 배정하는 Electron 데스크톱 앱입니다. React로 사무실·대화·일정을 표시하고, Three.js로 건물 전체 화면을 그립니다. `platform.json`의 `win32-x64`가 이 프로젝트의 기본 패키징 대상입니다.

## 현재 PC에서 바로 실행

빌드된 앱은 `release/win-x64/Pixel Office 0.10.76/Pixel Office.exe`입니다. 해당 폴더 전체를 유지한 채 실행하세요. Node.js 없이도 실행할 수 있으며, 업무 처리에는 이 PC의 Codex CLI와 로그인이 필요합니다.

소스를 수정한 뒤에는 프로젝트 루트의 **`Start Pixel Office.cmd`를 더블클릭**하세요. 필요한 npm 의존성을 설치하고 최신 소스를 빌드한 다음 앱을 실행합니다. 최초 실행 시 Electron 런타임을 다운로드하므로 인터넷 연결이 필요합니다.

터미널에서는 다음 순서로 실행합니다.

```powershell
npm ci
npm run build
npm start
```

개발 중 화면 변경을 바로 반영하려면 `npm run dev`를 사용합니다. 개발 서버는 `127.0.0.1:5173`을 사용하며, 이미 사용 중인 포트이면 오류를 출력하고 종료합니다. Electron 메인 프로세스나 preload를 수정했다면 개발 앱을 종료하고 다시 시작하세요.

## 프로젝트 구조

| 위치 | 역할 |
| --- | --- |
| `electron/main.ts`, `electron/preload.ts` | 앱 생명주기, 창, 파일 선택, 격리된 renderer IPC |
| `electron/codex.ts`, `electron/windows-codex.ts` | Codex 실행 파일 탐색, app-server JSON-RPC, 연결·요청 관리 |
| `electron/office.ts`, `electron/office-store.ts` | 부서·팀원·대화·업무 상태와 저장·복구 |
| `electron/team-*`, `electron/venture-*`, `electron/daily-routines.ts` | 팀 업무, 신사업 회의, 예약 업무 |
| `electron/thread-connections.ts`, `electron/desktop-thread-observer.ts` | 세션 복구와 외부 세션 사용 상태 확인 |
| `src/App.tsx`, `src/Workspace.tsx`, `src/OfficeScene.tsx` | 화면, 대화 창, 사무실 캐릭터와 이동 |
| `src/BuildingModel.tsx`, `src/building-*.ts` | Three.js 건물과 층별 업무 현황 |
| `assets/characters`, `role-prompts` | 캐릭터 자산과 역할별 인재상 문서 |
| `scripts` | 실행, 패키징, Electron UI 검증 |

Windows의 기본 앱 데이터 위치는 `%APPDATA%\Pixel Office`입니다. `office.json`에 부서·대화·일정을 저장하고, 공용 작업 폴더는 패키지 실행 시 앱 데이터 아래 `workspace`로 만듭니다. 개발 실행의 초기 공용 폴더는 이 저장소입니다. **연결 및 설정 → 에린·경리 작업 폴더 선택**에서 변경할 수 있습니다. 부서별 업무는 각 부서에 지정한 프로젝트 폴더를 사용합니다.

첨부파일과 인수인계 등 프로젝트 문서는 지정한 프로젝트의 `docs/office` 아래에 저장됩니다. `PIXEL_OFFICE_DATA`로 앱 데이터 위치를 지정할 수 있으며, 자동 검증은 별도 데이터 폴더를 사용합니다.

Codex 실행 파일은 명시적으로 선택한 경로, `CODEX_CLI_PATH`, PATH·일반 설치 경로, VS Code·VS Code Insiders·Cursor 확장 폴더 순으로 탐색합니다. Windows 탐색은 터미널의 확장 PATH가 없어도 동작합니다. 로그인 안내가 나오면 설치된 CLI에서 `codex login`을 실행하세요.

## 검증

```powershell
npm test                # 계정 없이 실행하는 단위 테스트
npm run test:local      # 빌드 + 실제 CLI 연결, README 읽기, 화면, 재시작 검증
```

`test:local`은 현재 Codex 로그인과 사용량을 사용합니다. 한글·공백이 있는 임시 프로젝트에서 README를 읽는 업무를 수행하며 테스트 데이터와 스크린샷은 `.test-artifacts`에 남깁니다. 기존 사무실 데이터와 프로젝트는 사용하지 않습니다.

빌드 후 계정 없이 UI를 확인하려면 `node scripts/attachments-smoke.cjs`, `node scripts/session-ownership-smoke.cjs`, `node scripts/connection-recovery-smoke.cjs`를 실행할 수 있습니다. 공용 테스트 런처가 Windows에서 Node 기반 가짜 CLI와 named pipe를 사용하며, 프로덕션의 실행 파일 검사에는 영향을 주지 않습니다.

패키지의 새 프로필·기본 폴더·역할 문서·폴더 선택을 확인하려면 다음 명령을 사용합니다.

```powershell
$env:OFFICE_TEST_APP = (Resolve-Path 'release/win-x64/Pixel Office 0.10.76/Pixel Office.exe').Path
npm run test:portable
# 같은 실행 파일로 실제 Codex 업무까지 검증하려면:
node scripts/local-smoke.cjs
```

`OFFICE_TEST_APP`을 설정한 터미널에서 소스 앱을 다시 검증하려면 `Remove-Item Env:OFFICE_TEST_APP`으로 해제하세요. 테스트 앱은 사용자 작업을 방해하지 않도록 숨긴 창으로 실행합니다.

## 빌드

Node.js 22.12 이상 또는 24 LTS와 npm이 필요합니다. Intel Mac용 앱의 패키징과 서명은 macOS에서 수행합니다. Windows x64용은 macOS 또는 Windows에서 빌드할 수 있습니다.

```sh
npm ci
npm run pack:portable
```

대상 Electron 런타임은 공식 릴리스에서 내려받아 `scripts/portable-targets.json`의 SHA-256과 비교합니다. 결과는 빌드 프로젝트의 `release/mac-x64` 또는 `release/win-x64`에 생깁니다. 이미 받은 Electron ZIP을 보관한 폴더를 `OFFICE_ELECTRON_ZIP_DIR`로 지정하면 같은 파일을 재사용합니다.

## 실행

- **macOS Intel**은 macOS 13 이상에서 ZIP을 풀고 `Pixel Office <버전>.app`을 엽니다. 번들은 ad-hoc 서명을 사용하므로 다운로드한 앱의 첫 실행에는 macOS 승인이 필요할 수 있습니다.
- **Windows x64**는 Windows 10 또는 11의 64비트 PC에서 ZIP 전체를 풀고 그 폴더 안의 `Pixel Office.exe`를 엽니다. 실행 파일과 함께 제공한 DLL 및 `resources` 폴더가 필요합니다. 현재 실행 파일은 Authenticode 서명을 사용하지 않습니다.
- 업무에는 각 컴퓨터의 Codex CLI와 로그인 세션을 사용합니다. CLI 자동 탐색이 안 되면 **연결 및 설정 → 실행 파일 선택**을 사용합니다. Windows에서는 공식 설치의 `codex.exe`를 선택합니다. Codex가 Windows 작업 샌드박스 설정을 요청하면 CLI에서 설정을 마친 뒤 다시 연결합니다.
- **연결 및 설정 → 에린·경리 작업 폴더 선택**에서 공용 프로젝트를 연결할 수 있습니다. 최초 실행 시 앱 데이터 아래에 기본 공용 작업 폴더를 만듭니다. 일반 팀원과 팀장은 각 부서의 프로젝트 폴더를 사용합니다.
- 사무실 상태, 팀원 대화, 일정은 실행한 컴퓨터의 앱 데이터에 저장됩니다. 데스크톱 세션 점유 표시에는 설치된 Codex Desktop의 호환 로컬 IPC가 필요합니다.
