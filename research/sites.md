# RightsUnion 网站参考与 GitHub Pages 适配

2026-12-26

建议首页优先回答两个问题。【我遇到的问题有没有类似案例？】【上次关注的事有结果了吗？】把搜索和最新进展放在首屏，保留投稿入口。口号和项目介绍移到关于页。以下属于设计建议，尚未改动首页布局。

## 三个参考

| 网站 | 具体观察 | RightsUnion 可以借用的做法 |
| --- | --- | --- |
| [AIHOT](https://aihot.news) · [作者截图](https://github.com/KKKKhazix/AIHOT/blob/main/docs/assets/shots-light.png) · [源码](https://github.com/KKKKhazix/AIHOT) | 在线主页本次返回 403。作者的 MyHOT 示例左侧是导航，中间按日期和时间列出标题、摘要与来源，上方可切换分类或搜索。开源版可把报道归入同一事件。 | 一件事只占一条。出现商家回应或处理结果时更新原条目，在首页显示本次新增的信息。报道数量与事实可信度分开。 |
| [AI Incident Database 事件 1](https://incidentdatabase.ai/cite/1/) · [源码](https://github.com/responsible-ai-collaborative/aiid) | 每起事件有编号、涉及主体、报道、回应和历史记录。 | 事件有永久链接。分列当事人陈述、公开文件和对方回应。读者可按主体查找其他案例，相关方可按编号补充或要求更正。 |
| [NewsFlow](https://mask2l.github.io/dailynewsflow/) · [模板](https://github.com/mask2l/dailynewsflow/blob/HEAD/templates/index.html) · [工作流](https://github.com/mask2l/dailynewsflow/blob/HEAD/.github/workflows/build.yml) | 通过 Actions 定时执行 Python 构建并发布静态网站。浏览器对标题、来源和分类做筛选。 | 用审核后的公开稿件生成页面和搜索索引。按提交触发构建即可，不需要定时抓取或常驻服务器。 |

## 访客路径

- 首页按最后实质进展倒序。搜索企业名或关键词，按消费、劳动、商家、隐私筛选。手机把导航收为一行，保留搜索框和投稿按钮。
- 列表展示标题、一句最新进展、更新日期、涉及主体、来源数。处理状态与材料来源分别标注，避免把收到的单方说法直接写成结论。
- 详情页固定链接，例如 cases/RU-001/。事件发生日与发布日期分开，时间线每条附来源和日期，转载合并。回应、更正、结果保留可见记录，涉及隐私的内容不进公开历史。
- 投稿在独立 Tally 页面完成。补充材料只需填写公开事件编号。不同意公开的材料不进入网站。

## 部署边界

[GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) 可直接托管 HTML、CSS、JS 和 JSON。AIHOT 依赖 Node.js 服务端、任务队列和 PostgreSQL，AIID 依赖 MongoDB、搜索服务和云函数。两者均不宜整套移植。

初期小规模可手工维护公开 JSON。规模增长后用 [GitHub Actions](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) 从公开 Markdown 生成详情页、索引和 RSS。构建流程不接触 Tally 原件、后台令牌或未公开稿件。静态资源和链接兼容 Pages 仓库子路径。全文搜索可后续采用 [Pagefind](https://pagefind.app/)。
