# LinguaFlow 外刊学习助手

LinguaFlow 是一个在本机运行的英文阅读与学习应用。首页提供每日精选与个性化推荐，文章广场收录可直接阅读的免费外刊。阅读时可以划词查释义、朗读和记笔记，然后集中复习收藏的词条。已收录的文章、个人文库和学习进度可在断网时继续使用。

![LinguaFlow 文章库](docs/screenshots/library.jpg)

[阅读器截图](docs/screenshots/reader.jpg) · [快速体验](docs/DEMO.md) · [测试记录](docs/TEST_REPORT.md) · [参赛交付物](交付物/README.md)

## 启动

使用 Node.js **22.13+** 和 npm，浏览器使用近期版本的 Chrome、Edge、Firefox 或 Safari。浏览器需要允许 IndexedDB。朗读还需要设备支持 Web Speech API 并提供英语声音。

```sh
npm ci
npm run dev
```

打开 [http://127.0.0.1:5173](http://127.0.0.1:5173)。一个本机进程同时提供前端和 API。开发和生产服务默认使用相同端口，请先停止开发服务再运行生产版本。固定使用同一个浏览器、主机名和端口可以访问同一份本地学习数据。

首次启动可从「我的文库」打开原创示例 **The Quiet Architecture of Cities**，划选 `refuge` 体验查词、收藏和复习。外刊会在应用运行期间分批收录。

```sh
npm run build
npm run start
npm test
```

`npm run preview` 等同于 `npm run start`。运行端到端测试时，先执行 `npx playwright install chromium`，再执行 `npm run test:e2e`。如果已有 Chrome，可将环境变量 `PLAYWRIGHT_CHANNEL` 设为 `chrome`。本机端口冲突时，可通过 `PORT` 修改应用端口，通过 `PLAYWRIGHT_PORT` 修改测试端口。

## 主要功能

| 类型 | 可用功能 |
| --- | --- |
| 首页 | 查看今日精选、续读、待复习词汇、个性化推荐和最新外刊。精选可主动换篇 |
| 文章广场 | 全文或标题检索，按来源、主题、难度和阅读状态筛选，按最新发布、最近收录或个人偏好排序，支持指定页跳转 |
| 我的文库 | 管理原创示例、收藏、已读内容及自行导入的文章。支持粘贴正文、批量上传 TXT、Markdown、PDF、DOCX、批量导入网址及保存 RSS 订阅 |
| 阅读器 | 继续上次阅读，调整字体大小、行距和主题，划词查词、朗读、高亮和记笔记，查看本篇学习小结 |
| 生词与复习 | 收藏生词并保留原句与来源，管理掌握度，使用四级记忆反馈进行间隔复习 |
| 学习与数据 | 查看打卡日历、连续天数和累计统计，导出 JSON 备份并预览恢复 |
| 可选 AI | 按需查看中文语境释义或长难句解析 |

## 使用

在「文章广场」点击标题即可阅读。打开或收藏过的外刊保留本地正文，已产生阅读记录、生词或笔记的文章可在「我的文库」找到。取消收藏后，已有学习记录的文章仍会留在文库。个人备份包含这些正文、学习记录与自定义订阅。

1. **导入文章。** 在「我的文库」点「导入文章」。支持粘贴原文、每批最多 12 个文件或网址，也可保存公开 RSS/Atom 订阅并从中挑选文章。确认前可检查预览并调整标题、分类和难度。PDF 需含文本层，文本文件使用 UTF-8。仅导入你有权保存的公开内容。
2. **阅读与划词。** 用鼠标拖选或在触屏长按并调整选区。在浮层点「词典」「收藏」「发音」或「笔记」。基础词典查询单个英文词，结果有数据时提供 IPA 与对应释义的中文翻译。选句可保存为可编辑的原文高亮。阅读页边栏汇总本篇生词与笔记。
3. **复习与打卡。** 新词立即到期。第一次复习选择「再来一次」「困难」「记得」「很简单」，分别安排到 10 分钟、1 天、2 天、4 天后。后续间隔按上次间隔及反馈调整，上限 365 天。标记文章完成或提交一张到期卡的反馈后计入当日打卡。文章完成只统计一次。
4. **朗读。** 打开阅读控制栏中的「朗读设置」，可选择声音、设定语速、朗读全文、暂停、继续和停止。也可从划词浮层朗读选区。切换文章或离开阅读页时停止。
5. **备份。** 在设置中导出 JSON，在另一个浏览器或同一浏览器中导入。确认替换前会显示各类记录的数量。恢复使用数据库事务，备份包含学习资料和阅读偏好。示例文章随应用提供。AI Key 与词典缓存独立存放，不进入备份。

### 可选 AI

在「设置」填入兼容模型服务的 HTTPS API Base URL（通常以 `/v1` 结尾）、模型名称和 API Key，测试连通性后启用。会话配置只保存在网页内存，刷新后清除。同样可以将 `.env.example` 复制为 `.env`，配置 `AI_BASE_URL`、`AI_MODEL`、`AI_API_KEY` 后重启本机服务。可信本地模型地址可通过服务端 `.env` 配置。界面会话配置优先。

服务器将请求发送到所配置服务的 `/chat/completions`。点击「语境」或「析句」时会发送选区、所在句及必要相邻上下文。模型需接受兼容的 Chat Completions 请求并能返回 JSON 文本。无 Key 时仍可正常阅读、查词、记笔记、复习、朗读、备份和查看统计。

## 外刊来源与授权

外刊同步无需 API Key。程序运行时分批收录正文，先显示已完成的文章，随后补充历史目录。内容池默认保存到项目目录的 `.linguaflow/catalog.json`，目标约 425 篇，充分积累后按来源比例、时效与正文质量轮换较旧条目。最新刊目每 6 小时检查一次，失败会自动重试。收藏与学习快照独立保存在浏览器中。

| 来源 | 使用范围 |
| --- | --- |
| [VOA Learning English RSS](https://learningenglish.voanews.com/rssfeeds) | 选用有 VOA 原创制作署名的教学文章，过滤通讯社正文，提供可核实的 VOA 原声。原文和个人译解保留来源。[VOA 条款](https://learningenglish.voanews.com/p/5374.html) · [Learning English 内容使用说明](https://learningenglish.voanews.com/p/6861.html) |
| [Global Voices RSS](https://globalvoices.org/feed/) | 按 [转载指南](https://globalvoices.org/about/global-voices-attribution-policy/)与 [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) 展示带作者和原文链接的原创正文。过滤已标注的合作转载，省略内嵌音视频和单独引用块。AI 析句用于个人学习。[Global Voices 的编辑 AI 政策](https://globalvoices.org/about/global-voices-policy-on-ai/) |
| [NASA RSS](https://www.nasa.gov/rss-feeds/) | 选用 NASA 官方署名的新闻稿和科技文章，过滤机构标志。[NASA 媒体使用指南](https://www.nasa.gov/nasa-brand-center/images-and-media/) |
| [Our World in Data](https://ourworldindata.org/latest) | 通过 Atom 订阅与文章历史目录收录社会、经济、教育和公共健康等原创文章。保留作者、链接和 CC BY 4.0 署名。[内容使用说明](https://ourworldindata.org/faqs) |
| [NOAA Ocean Service](https://oceanservice.noaa.gov/facts/) | 收录 NOAA 的海洋知识和科普文章，保留来源。[NOAA 使用说明](https://oceanservice.noaa.gov/about/faq.html) |
| [NASA Earth Observatory](https://science.nasa.gov/earth/earth-observatory/subscribe/feeds/) | 通过官方 RSS 收录地理、气候和自然事件报道，保留出处并过滤另行标注权利的材料。[Earth Observatory 使用说明](https://earthobservatory.nasa.gov/image-use-policy) |
| [Gutendex](https://gutendex.com/) 与 [Project Gutenberg 镜像](https://www.gutenberg.org/MIRRORS.ALL) | 选用目录标注在美国无版权限制、作者与译者去世已逾百年的英文作品，从 Old Dominion University 镜像读取短篇节选。阅读页注明节选、电子版原文及 [Project Gutenberg 许可](https://www.gutenberg.org/policy/license)。美国以外地区可能适用当地不同的版权期限。 |

正文以纯文本排版。配图优先从订阅、Open Graph 和文章主图中提取，浏览器直接加载原图地址，并在阅读页显示可取得的图片署名。找不到合适图片或图片加载失败时采用纯文字版式。五篇原创示例保留各自的封面。配置了 AI 的用户可按需查询所选内容的释义和句法。

## 技术与第三方来源

前端用 React、TypeScript、Vite 和手写响应式 CSS。数据库使用 Dexie 和 IndexedDB。Node.js 服务通过 Hono 提供 API，通过 Readability 和 jsdom 提取纯文本、配图地址和署名。原创封面和字库随构建产物在本机提供。

下表版本取自项目锁文件，许可证取自已安装包元数据及项目许可证。完整依赖树见 `package-lock.json`。浏览器随包分发的库及字体许可证收录于 [public/licenses](public/licenses)。

| 用途 | 依赖 / 来源 | 许可证 |
| --- | --- | --- |
| 前端 | [React / React DOM](https://github.com/react/react) 19.3.1、[React Router](https://github.com/remix-run/react-router) 7.18.5 | MIT |
| 本地数据库及校验 | [Dexie](https://github.com/dexie/Dexie.js) 4.4.7、[Zod](https://github.com/colinhacks/zod) 4.6.7 | Apache-2.0、MIT |
| Node 服务 | [Hono](https://github.com/honojs/hono) 4.13.18、[Hono Node server](https://github.com/honojs/node-server) 1.19.19 | MIT |
| 网页导入 | [Readability](https://github.com/mozilla/readability) 0.6.0、[jsdom](https://github.com/jsdom/jsdom) 26.1.0、[robots-parser](https://github.com/samclarke/robots-parser) 3.0.1 | Apache-2.0、MIT、MIT（jsdom 保留包内第三方通知） |
| 文档导入 | [PDF.js](https://mozilla.github.io/pdf.js/) 5.7.284、[fflate](https://github.com/101arrowz/fflate) 0.8.3 | Apache-2.0、MIT |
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

本项目使用 **OpenAI Codex** 协助实现阅读与复习、排查外刊同步、编写示例文章及回归测试，使用 **OpenAI ImageGen** 生成示例封面。具体代码、提交和验证见 [开发文档](交付物/开发文档.md)。
