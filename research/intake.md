# RightsUnion 托管收件调研

2026-12-26 核对公开文档与源码。尚未创建第三方账户、投递真实材料或验证生产服务。本文不在 Pages 发布目录内。

## 当前建议（对公众匿名）

允许管理员看到 IP。重点是访客不能查看其他投稿、附件和 IP，且不要求投稿人注册。平台自身仍可能处理访问日志。目前尚未核验实际公开页是否暴露收件账号信息。

首选 [Tally 免费表单](https://tally.so/help/file-uploads)。Pages 只放公开填写链接。使用事件类型、事件经过、脱敏附件和是否同意公开脱敏摘要四项，默认不公开。无需姓名、电话或邮箱。建议每次最多 5 个 PDF、PNG 或 JPEG，免费版单文件上限 10 MB。关闭结果共享、第三方集成和附件转发。导出到外部工具可能生成免登录的带令牌链接。遵守[禁止收集机密信息的规定](https://tally.so/help/faq)和[公平使用政策](https://tally.so/help/fair-use-policy)。

其他候选：
- [Dropbox Basic](https://help.dropbox.com/share/create-file-request) 可免费收件，但[投稿者可能被要求填写姓名和邮箱](https://help.dropbox.com/share/received-file-request)。
- [MEGA 上传页](https://github.com/meganz/webclient/blob/master/js/filerequest_upload.js) 有显示所有者名称的逻辑，不能假设创建者匿名。尚未证实公开页面会展示邮箱。
- [pCloud File Requests](https://help.pcloud.com/article/file-requests) 支持匿名访客只上传，未确认免费套餐限制。
- [Koofr](https://koofr.eu/help/share-files-and-folders/how-can-i-change-the-expiration-date-of-the-link-i-want-to-share/) 免费分享链接有期限。
- [Google Forms](https://support.google.com/docs/answer/15473134?hl=en) 上传需要登录，不符合要求。

## 早期方案（同时考虑对收件人的匿名性）

公开案例与原始材料分开。第一阶段只收脱敏文字。若必须从第一天起收敏感附件，暂缓开放，直到验证收件方和服务方分别能看到什么。不要把下载链接、原件或解密密钥写入公开仓库、Issues 或网站配置。

| 服务 | 适用范围与证据 | 风险 |
| --- | --- | --- |
| [Hush Line](https://hushline.app/start-here.html) | 免费托管，运营者可用用户名注册，投稿者无需账号，支持配置 PGP、Proton Mail 及回复链接。 | [隐私政策](https://github.com/scidsg/hushline/blob/main/docs/PRIVACY.md)明确数据库不存 IP 和浏览器标识，但有认证时间等记录。消息默认保留到删除。邮件转发增加关联。未确认原生附件支持。 |
| [Sync](https://help.sync.com/hc/en-us/articles/38275613013907-Requesting-files-with-upload-enabled-links) | 付费收件，选择 Hide folder contents 后投稿者无法浏览其他材料。 | [活动记录](https://help.sync.com/hc/en-us/articles/38275626752531-How-to-manage-shared-link-permissions)可能向收件人展示链接访问 IP 和时间。[账户及账单信息](https://www.sync.com/privacy/)也有身份关联。 |
| [Tresorit](https://support.tresorit.com/hc/en-us/articles/360012807300-File-requests-overview) | 托管文件请求。 | 即便关闭邮箱验证也要求上传者提供邮箱。 |
| [SendSafely](https://support.sendsafely.com/hc/en-us/articles/360004713432-Hosted-Dropzone-Set-Up) | 可托管收件表单。 | [隐私政策](https://www.sendsafely.com/privacy/)包含 IP、浏览器及系统日志。 |
| [Wormhole](https://wormhole.app/faq) | 临时端到端加密传输，5 GB 以内在服务器保留 24 小时，更大文件走点对点。 | 不是固定收件箱，链接泄漏、时间关联、网络元数据和过期漏收均需考虑，不建议用于高风险材料。 |

## 上线前要验证什么

1. 用虚构样本分别从投稿端和收件端测试，检查通知、访问日志、文件名、下载记录、回复链接及公开资料是否暴露身份。核查密钥中是否包含邮箱。只用测试数据验证删除及备份期限。
2. 核实平台、托管商、邮件服务各自的数据保留和披露规则。加密内容不能隐藏访问时间、网络地址或文件内部的身份线索。
3. [GitHub Pages 会记录 IP](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)。单独公布经验证的投稿地址，避免要求投稿人必须先访问主页。发布前复核 Git 作者、提交邮箱、历史记录与附件元数据。
4. 对外准确说明能否跟进、谁能读到内容、保留多久、如何申请删除。投稿不视为授权公开，发布前另行确认并复核脱敏。
