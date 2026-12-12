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

## 二、GitHub Release 自动编译签名安卓 APK

1. 在 GitHub 仓库 **Settings → Secrets and variables → Actions** 配置：
   - `VITE_API_BASE_URL`：你的后端 **HTTPS** 地址（末尾不要加 `/`）
   - `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`
2. 正式发版流程：
   ```bash
   git tag v1.0.2
   git push origin v1.0.2
   ```
3. CI 会自动执行：
   - `npm run lint`（TypeScript 类型检查）与 `npm test`（单元测试）
   - HTTPS-only 生产构建与 Release 签名（正式 Tag 缺少签名密钥时直接中止，绝不降级为 Debug 包）
   - `apksigner verify` 证书验签与生成 `.apk.sha256` 校验文件，一并发布到 GitHub Release。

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
`release-output/` 下的私有 Web、调试签名 APK、摘要和报告仅供本地使用。
试学版包名为 `com.nurnote.app.trial`，与公开版存储隔离。需要保留同一调试签名才能覆盖安装。
扩展题库和病例目前仅支持导入校验与存储，尚未接入答题和判分。
