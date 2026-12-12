# 护小记（NurNote）部署与安卓 APK 自动编译指南

## 一、部署后端服务（供网页版 + 安卓 APK 调用 AI）

### 必配与推荐环境变量（腾讯云 CloudBase 云托管 / Docker）

| 变量名 | 说明 | 是否必须 |
| --- | --- | --- |
| `DEEPSEEK_API_KEY` | DeepSeek API 密钥（默认调用 `deepseek-flash`，同时支持文本与拍题识图） | 必须 |
| `APP_INVITE_CODES` | 访问邀请码，逗号分隔（如 `hushi-a1,hushi-b2`）。**公网部署强烈建议配置**，配置后所有 `/api/ai/*` 接口都需要先在 App「设置」中输入邀请码解锁 | 公网必配 |
| `APP_TOKEN_SECRET` | 32 位以上随机字符串，用于签发无状态会话令牌（容器重启不失效） | 公网必配 |
| `DAILY_USER_AI_LIMIT` | 单用户每日 AI 调用次数上限（默认 `40`） | 可选 |
| `DAILY_GLOBAL_AI_LIMIT` | 全站每日 AI 调用总上限（默认 `120`） | 可选 |
| `CORS_ORIGIN` | 额外允许跨域访问的前端域名（逗号分隔，禁止 `*`） | 可选 |

### 方式 1：Docker 启动
```bash
docker build -t nurnote .
docker run -d --name nurnote --restart unless-stopped \
  -p 3000:3000 \
  -e DEEPSEEK_API_KEY="你的DeepSeek密钥" \
  -e APP_INVITE_CODES="你的邀请码1,朋友邀请码2" \
  -e APP_TOKEN_SECRET="32位以上随机密钥" \
  nurnote
```

### 方式 2：Node.js 直接启动
```bash
cp .env.example .env
# 编辑 .env 填入 DEEPSEEK_API_KEY、APP_INVITE_CODES、APP_TOKEN_SECRET
npm install
npm run build
NODE_ENV=production npx tsx server.ts
```

### 验证接口
- 存活检查：`GET https://你的域名/api/health` → 返回 `status: "alive"`、`authEnabled: true`、`keyConfigured: true`。
- 真实 AI 连通性检测：打开 App 右上角「设置」输入邀请码解锁后，点击「检测 AI 真实连通」（调用受保护的 `POST /api/ai/diagnose`）。

---

## 二、Android 正式版在本机签名

2026-12-13 起，正式版使用独立的 PKCS12 密钥库，别名为 `nurnote-release`。正式包名为 `com.nurnote.app`。签名前核对 `scripts/check-release-signer.mjs` 固定的公开证书指纹。不要拿试学版 APK 或试学密钥替代正式版。

在可信的 Windows 工作站用 PowerShell 7、Java 21 和 Android Build Tools 35.0.0 构建。使用公开模式的 Web 产物，在独立 Capacitor 工程中按正式工作流执行同步、版本配置和 `assembleRelease`。设定唯一递增的 versionCode 和三段数字版本号。确认没有私有文件，核对 API 地址、测试和版本号后再执行本地签名。

```powershell
./scripts/sign-local.ps1 -UnsignedApk ./android/app/build/outputs/apk/release/app-release-unsigned.apk
```

脚本校验包名、调试标记、空知识模块和正式证书，生成本地 APK 与 SHA-256 文件。已有同名产物时会停止。若构建工具更改了空模块格式，先核对产物再更新校验。脚本不会上传或发布。

- 当前工作站的签名文件由 Windows 账户权限保护。口令由当前用户的 DPAPI 加密，不能把该文件当作跨机器恢复凭据。
- 加密的密钥库与独立恢复凭据分开保管。迁移系统前应另做一份用独立密码保护的离线副本。连接离线存储后运行 `./scripts/export-signing-backup.ps1 -Destination E:\`（盘符按实际情况修改），按提示输入新的高强度密码并另行保存。取得该副本后，使用 `-KeyStore <副本路径> -PromptForPassword` 交互验签，不能将密码传到命令行或日志。
- 仓库仍保留可选的 GitHub Release 工作流。当前未托管正式签名 Secrets，推送版本标签和手动触发均不能完成云端签名。普通 main 推送只走 CI，不发布 APK。

## 本地私有试学版

公开环境使用 Node 22.14+、`npm ci`、`npm run build` 和 `npm start`，端口 3000。
普通构建始终不读私有包。AI Studio 从 GitHub 同步后可继续使用原有入口。
私有版禁止上传到公开 Web、GitHub Actions 制品和 Release。

在本机设置 JDK 21（PATH 中包含 java 和 jar）及 ANDROID_HOME（API 35，Build Tools 35.0.0 和 34.0.0）。
将以下三个原始 JSON 放在忽略目录 `.private-packs/` 中：

- `nurnote-knowledge-beta-0.1.json`
- `nurnote-knowledge-beta-0.2-preview1.json`
- `nurnote-knowledge-beta-0.2-preview2.json`

运行 `npm run test:private` 验证真实升级，再用 `npm run apk:private` 完成验收、构建和签名验证。
可通过 `NURNOTE_BUNDLED_KNOWLEDGE_PACK` 指定当前包路径。版本及摘要固定在 `scripts/private-pack.ts`。
`release-output/` 下的私有 Web、调试签名 APK、摘要和报告仅限本地或受限试学渠道使用。
试学版包名为 `com.nurnote.app.trial`，与公开版存储隔离。需要保留同一调试签名才能覆盖安装。
扩展题库和病例目前仅支持导入校验与存储，尚未接入答题和判分。

### 试学版更新与权限

v6 起可将受限 Google Drive 文件夹 ID 单独写入本机 `.private-packs/trial-folder.txt`。构建时固化到试学 APK，更新清单不能指定下载地址。未配置时继续提示联系维护者。仅上传经验证的 APK，核对云端 SHA-256 与账号权限后才推送版本清单。仅向明确受邀的账号授予读取权限。v5 用户需要手动获取第一次更新。

从 v5 开始，构建脚本从 `updates/trial.json` 读取版本号和 versionCode。发新版时同时递增这两个值，填写简短、可公开的更新说明。先完成本地构建并核验安装包，再将清单提交到 main。清单生效即开始提示更新，私有 APK 仍由维护者单独提供。请勿在清单填写下载地址、密钥、知识内容或个人信息。

Android 试学版在学习数据就绪后检查一次 GitHub 上的清单。离线启动时等待联网，超时不阻塞使用。首页提醒可稍后处理或跳过该版本；设置中的手动检查忽略跳过记录。试学版不会从公开 Release 下载应用。v4 及更早版本首次升级需手动获取新版。

试学版使用非调试构建和本机原有 Android Debug 证书，以兼容 v3/v4。脚本核对证书 SHA-256 和权限，原密钥缺失或签名变化时停止交付。仅供私下试用。对外正式版独立使用正式签名，不能用该试学密钥。
拍照由系统相机处理，文件由用户通过系统选择器选取。通知仅由设置中的按钮申请，版本检查无需通知权限。
