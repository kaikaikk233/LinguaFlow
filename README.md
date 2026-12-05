# LinguaFlow 外刊学习助手

LinguaFlow 是一个在本机运行的英文阅读与学习应用。首页每天推荐一篇文章，联网后自动同步免费外刊，阅读时可以划词查释义、朗读和记笔记，读完再集中复习收藏的词条。原创示例和已打开过的外刊可离线阅读。学习资料和进度保存在当前浏览器的 IndexedDB 中。

![LinguaFlow 文章库](docs/screenshots/library.jpg)

[阅读器截图](docs/screenshots/reader.jpg) · [快速体验](docs/DEMO.md) · [测试记录](docs/TEST_REPORT.md)

## 启动

使用 Node.js **22.12+（推荐 22 LTS）** 和 npm，浏览器使用近期版本的 Chrome、Edge、Firefox 或 Safari。浏览器需要允许 IndexedDB。朗读还需要设备支持 Web Speech API 并提供英语声音。

```sh
npm install
npm run dev
```

打开 [http://127.0.0.1:5173](http://127.0.0.1:5173)。一个本机进程同时提供前端和 API。开发和生产服务默认使用相同端口，请先停止开发服务再运行生产版本。固定使用同一个浏览器、主机名和端口可以访问同一份本地学习数据。

```sh
npm run build
npm run start
npm test
```

`npm run preview` 等同于 `npm run start`。已有锁文件时也可用 `npm ci` 安装。运行端到端测试时，先执行 `npx playwright install chromium`，再执行 `npm run test:e2e`。如果已有 Chrome，可将环境变量 `PLAYWRIGHT_CHANNEL` 设为 `chrome`。本机端口冲突时，可通过 `PORT` 修改应用端口，通过 `PLAYWRIGHT_PORT` 修改测试端口。

## 主要功能

| 类型 | 可用功能 |
| --- | --- |
| 今日精选 | 根据阅读历史、难度、近期生词与文章时效本地排序，当天保持选题，读完可取下一篇 |
| 外刊发现 | 同步四个外部来源，按来源、主题和难度筛选，支持刷新、换一批和收藏 |
| 我的文库 | 搜索与筛选内置原创示例、手动导入和收藏的外刊；支持文本、UTF-8 `.txt` / `.md` 文件或公开 URL 导入 |
| 阅读器 | 继续上次阅读，调整字体大小、行距和主题，划词查词、朗读、高亮和记笔记，查看本篇学习小结 |
| 生词与复习 | 收藏生词并保留原句与来源，管理掌握度，使用四级记忆反馈进行间隔复习 |
| 学习与数据 | 查看打卡日历、连续天数和累计统计，导出 JSON 备份并预览恢复 |
| 可选 AI | 按需查看中文语境释义或长难句解析 |

## 使用

在「外刊发现」点击标题即可阅读，收藏后会出现在「我的文库」。打开或收藏过的外刊保留本地正文，后续仍可继续阅读和查看原句、笔记。取消收藏只从文库移除条目，保留阅读记录。备份包含这些正文与学习记录，订阅缓存和当天选题会在恢复后重新使用或生成。

1. **导入文章。** 在文章库选「导入文章」，粘贴原文、上传文件或填公开网址。公开网址先提取和预览正文再保存。自动难度基于篇幅、平均句长和八字符以上单词的比例，可在导入时或阅读页修改。仅导入有权使用的内容。
2. **阅读与划词。** 用鼠标拖选或在触屏长按并调整选区。在浮层点「词典」「收藏」「发音」或「笔记」。基础词典查询单个英文词，结果有数据时提供 IPA 与对应释义的中文翻译。选句可保存为可编辑的原文高亮。阅读页边栏汇总本篇生词与笔记。
3. **复习与打卡。** 新词立即到期。第一次复习选择「再来一次」「困难」「记得」「很简单」，分别安排到 10 分钟、1 天、2 天、4 天后。后续间隔按上次间隔及反馈调整，上限 365 天。标记文章完成或提交一张到期卡的反馈后计入当日打卡。文章完成只统计一次。
4. **朗读。** 打开阅读控制栏中的「朗读设置」，可选择声音、设定语速、朗读全文、暂停、继续和停止。也可从划词浮层朗读选区。切换文章或离开阅读页时停止。
5. **备份。** 在设置中导出 JSON，在另一个浏览器或同一浏览器中导入。确认替换前会显示各类记录的数量。恢复使用数据库事务，备份包含学习资料和阅读偏好。示例文章随应用提供。AI Key 与词典缓存独立存放，不进入备份。

### 可选 AI

在「设置」填入兼容模型服务的 HTTPS API Base URL（通常以 `/v1` 结尾）、模型名称和 API Key，测试连通性后启用。会话配置只保存在网页内存，刷新后清除。同样可以将 `.env.example` 复制为 `.env`，配置 `AI_BASE_URL`、`AI_MODEL`、`AI_API_KEY` 后重启本机服务。可信本地模型地址可通过服务端 `.env` 配置。界面会话配置优先。

服务器将请求发送到所配置服务的 `/chat/completions`。点击「语境」或「析句」时会发送选区、所在句及必要相邻上下文。模型需接受兼容的 Chat Completions 请求并能返回 JSON 文本。无 Key 时仍可正常阅读、查词、记笔记、复习、朗读、备份和查看统计。

## 外刊来源与授权

外刊同步无需 API Key。程序启动时检查更新，成功后按来源缓存 6 小时。失败时继续使用该来源的已缓存内容，并按 15 分钟间隔重试。「刷新外刊」可提前检查，重复请求会合并并受一分钟冷却限制。推荐和生词匹配都在本机完成。

| 来源 | 使用范围 |
| --- | --- |
| [VOA Learning English RSS](https://learningenglish.voanews.com/rssfeeds) | 选用有 VOA 原创制作署名的教学文章。排除通讯社内容及权利不明确的图片，提供可核实的 VOA 原声。原文和个人译解需保留来源，适用 [VOA 条款](https://learningenglish.voanews.com/p/5374.html) 与 [Learning English 内容使用说明](https://learningenglish.voanews.com/p/6861.html)。 |
| [Global Voices RSS](https://globalvoices.org/feed/) | 按 [转载指南](https://globalvoices.org/about/global-voices-attribution-policy/)与 [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) 展示带作者和原文链接的原创正文。过滤已标注的合作转载，并省略图片、音视频和单独引用块。用户请求的 AI 析句只作为个人学习辅助，不作为 Global Voices 的译文发布。[Global Voices 的编辑 AI 政策](https://globalvoices.org/about/global-voices-policy-on-ai/) |
| [NASA RSS](https://www.nasa.gov/rss-feeds/) | 选用 NASA 官方署名的新闻稿和科技文章。封面限同一媒体块明确署名 NASA 的新闻照片，排除标志和带第三方权利标记的素材。[NASA 媒体使用指南](https://www.nasa.gov/nasa-brand-center/images-and-media/) |
| [Gutendex](https://gutendex.com/) 与 [Project Gutenberg 镜像](https://www.gutenberg.org/MIRRORS.ALL) | 选用目录标注在美国无版权限制、作者与译者去世已逾百年的英文作品，从 Old Dominion University 镜像读取短篇节选。阅读页注明节选、电子版原文及 [Project Gutenberg 许可](https://www.gutenberg.org/policy/license)。美国以外地区可能适用当地不同的版权期限。 |

正文以纯文本排版，封面缺少适用授权时使用项目现有的主题图片。配置了 AI 的用户可按需查询所选内容的释义和句法，应用不会批量翻译外刊或自动把正文提交给模型服务。

## 技术与第三方来源

前端用 React、TypeScript、Vite 和手写响应式 CSS。数据库使用 Dexie 和 IndexedDB。Node.js 服务通过 Hono 提供 API，通过 Readability 和 jsdom 提取文章，传给浏览器的是纯文本。封面和字库均随构建产物在本机提供。

下表版本取自项目锁文件，许可证取自已安装包元数据及项目许可证。完整依赖树见 `package-lock.json`。浏览器随包分发的库及字体许可证收录于 [public/licenses](public/licenses)。

| 用途 | 依赖 / 来源 | 许可证 |
| --- | --- | --- |
| 前端 | [React / React DOM](https://github.com/react/react) 19.3.1、[React Router](https://github.com/remix-run/react-router) 7.18.5 | MIT |
| 本地数据库及校验 | [Dexie](https://github.com/dexie/Dexie.js) 4.4.7、[Zod](https://github.com/colinhacks/zod) 4.6.7 | Apache-2.0、MIT |
| Node 服务 | [Hono](https://github.com/honojs/hono) 4.13.18、[Hono Node server](https://github.com/honojs/node-server) 1.19.19 | MIT |
| 网页导入 | [Readability](https://github.com/mozilla/readability) 0.6.0、[jsdom](https://github.com/jsdom/jsdom) 26.1.0、[robots-parser](https://github.com/samclarke/robots-parser) 3.0.1 | Apache-2.0、MIT、MIT（jsdom 保留包内第三方通知） |
| 公网请求 | [undici](https://github.com/nodejs/undici) 7.30.2、[ipaddr.js](https://github.com/whitequark/ipaddr.js) 2.5.0 | MIT |
| 图标 | [Lucide](https://github.com/lucide-icons/lucide/blob/main/LICENSE) 0.577.0 | ISC，保留源自 Feather 的 MIT 通知 |
| 字体 | Fontsource [Inter](https://fontsource.org/fonts/inter) 5.3.0、[Newsreader](https://fontsource.org/fonts/newsreader) 5.3.0 | SIL OFL 1.1 |
| 编译测试 | [Vite](https://github.com/vitejs/vite) 7.3.8、[Vite React 插件](https://github.com/vitejs/vite-plugin-react) 5.2.0、[Vitest](https://github.com/vitest-dev/vitest) 4.1.12 | MIT |
| 类型与浏览器测试 | [TypeScript](https://github.com/microsoft/TypeScript) 5.9.3、[Playwright](https://github.com/microsoft/playwright) 1.65.1、[fake-indexeddb](https://github.com/dumbmatter/fakeIndexedDB) 6.2.8 | Apache-2.0 |
| 类型定义 | [DefinitelyTyped](https://github.com/DefinitelyTyped/DefinitelyTyped) 的 Node 22.20.5、React 19.3.0、React DOM 19.3.0 | MIT |
| 浏览器朗读 | [Web Speech API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Speech_API) | 浏览器内置接口，系统语音由设备提供 |
| 示例原文和内置词条 | LinguaFlow 原创，见 `src/examples.ts` | 随本项目提供 |
| 示例封面 | 用 OpenAI ImageGen 为本项目生成，见 `public/covers` | 按 [OpenAI 使用条款](https://openai.com/policies/terms-of-use/)使用生成输出 |

在线词典使用 [FreeDictionaryAPI.com v1](https://freedictionaryapi.com/api/v1)，数据来自 [英文 Wiktionary](https://en.wiktionary.org/)，授权为 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。结果展示词条来源及许可。缓存保留来源字段，界面筛选并重排释义。再分发原数据或改编内容时应保留署名、来源和许可链接，说明改动，并依据协议以相同许可发布改编内容。

## 成本与已知限制

- 软件和非 AI 核心功能免费。自行配置的模型接口可能收费，费用由用户承担。在线词典可受网络和配额影响。缓存或标明来源的词条可在离线时使用。
- 公开网页导入尽力提取可访问的 HTML 正文。订阅、登录、站点禁止抓取、正文依赖脚本、编码或结构特殊时可能失败。如果本机网络将公网域名解析到保留网段，网址导入会提示改用粘贴。已导入内容存放在当前浏览器中。
- 音色与播报表现取决于浏览器和系统。自动难度适用于近似分级。清除站点数据后可用预先导出的 JSON 恢复。
- 项目按单用户本机使用设计，默认监听回环地址。浏览器测试及实际服务的核验范围见 [测试报告](docs/TEST_REPORT.md)。

## AI 工具使用声明

本项目使用 **OpenAI Codex** 协助实现应用、编写示例文章与测试，使用 **OpenAI ImageGen** 生成示例封面。
