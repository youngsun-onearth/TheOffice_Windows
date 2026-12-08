# Pixel Office · Windows x64

이 폴더에는 Pixel Office의 기능과 화면을 구성하는 소스와 그래픽 자산이 들어 있습니다. `platform.json`의 대상이 이 복사본의 실행 파일을 결정합니다. 소스는 공통 프로젝트에서 생성하며 플랫폼마다 따로 수정할 필요가 없습니다.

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
