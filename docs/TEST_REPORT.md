# 测试报告

## 第一轮

| 命令或操作 | 实测结果 |
| --- | --- |
| `npm install --fetch-retries=1 --no-audit --no-fund` | 成功安装 152 个包并生成锁文件。运行环境为 Windows，Node.js 24.16.0，npm 11.13.0。 |
| `npm run build` | TypeScript 和 Vite 生产构建通过。Vite 报告了依赖注释及脚本包体积提示。 |
| `npm test` | 12 项全部通过，覆盖持久化、并发防重复、四档 SRS 调度、难度、备份、本地日期、网址导入、在线词典解析与 AI 响应。 |
| `npm run dev` | 成功启动，首页 HTTP 200。 |
| 公开词典访问 | Free Dictionary API 在线词条 `staircase` 返回 HTTP 200，包含两个条目与 Wiktionary 署名信息。 |

自动化测试中的四档复习时间使用固定时钟，词典、模型和远程网页使用受控响应。未使用真实付费模型。
