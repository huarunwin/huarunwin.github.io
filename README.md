# 华润赢静态阅读站

[打开阅读站](https://huarunwin.github.io/) · [华润赢主站](https://huarun.win/) · [查看同步记录](https://github.com/huarunwin/huarunwin.github.io/actions/workflows/pages.yml)

本仓库维护 GitHub Pages 的发布配置。网站内容来自 [本站已确认的数据分支](https://github.com/huarunwin/huarunwin.github.io/tree/codex/site-snapshot)。首页、应用、机场、VPS、文章、动态和百科可以在 Pages 上浏览。页面中的图标、截图、头像、文章配图和社交分享图也由 Pages 提供。纠错和账户功能使用主站。作品和第三方素材沿用原有权利声明。

2026-12-20 起，[VPS 项目站](https://github.com/huarunwin/vps)独立发布 [同域 /vps/](https://huarunwin.github.io/vps/)。根站工作流不检出 VPS 页面、专属资产和筛选索引，仍提供导航。根站版本记录需包含 `separateVps=true`，项目站单独核对 [version.json](https://huarunwin.github.io/vps/version.json)。过渡期两站只读同一公开镜像，旧客户端仍需要它。切换数据源前先验证旧图片恢复。回滚时先还原根站的检出与构建配置，验证完整产物后再撤下项目站。

机场购买按钮直接打开该机场的推广地址，缺少有效推广地址时使用已登记官网。发布器从同一快照的 `airport-purchases.json` 读取主站已核验的最终目标，写入列表、详情页及手机底栏的原生链接。浏览器筛选后的卡片也使用同一份映射。主站的购买点击统计只覆盖经过主站购买入口的访问。

数据分支只接收主站或动态完成发布后核对过的公开内容。新版回执的 snapshotSha 与兼容字段 mirrorSha 指同一数据提交。main 保留渲染器和已核验的历史截图。旧共享镜像已经退役。

GitHub 托管运行器每 15 分钟检查一次镜像，实际运行时间由 GitHub 调度。工作流按固定的镜像提交生成站点，并与[线上版本记录](https://huarunwin.github.io/mirror-version.json)比较。发布代码相同，且镜像提交一致或只有 VPS 目录、首页、专属资源和索引不同，则跳过构建。此时 mirrorSha 保留实际部署的输入版本。目录树不完整或无法比较时重新构建。需要立即检查或在失败后重试时，在 Actions 中选择 **Publish the reading site → Run workflow**。已上线版本在下一次成功部署时更新。

发布器根据公开页面路径选择 HTML 及浏览器所需的脚本、样式、字体和目录索引。页面保留主站的 canonical，站内阅读链接支持直接打开和刷新。镜像中部分详情页已为原生客户端精简，阅读站直接显示这些页面的 HTML 正文。GitHub Pages 使用本仓库自带的 `GITHUB_TOKEN` 和 OIDC 发布，主站和客户端镜像的发布流程各自独立。

动态详情兼容两种快照：旧版内含导航和页脚，新版用 `hrw-layout-v1` 标记引用同次提交的 `_reader/shell/<SHA-256>.html`。发布器先校验摘要及插入位置，再恢复布局并改写链接；片段缺失、篡改或版本不支持都会中止构建。浏览器不另取片段，这些静态详情只需小型主题切换脚本，无需下载全站路由、图片和购买地址索引。标记为 `data-static-releases="1"` 的应用版本页不注入脚本。首次启用新版快照前先发布兼容的阅读站，并在版本记录中核对 `rendererSha`；同步后再核对 `mirrorSha`、`sharedLayoutPages`、`layoutFragments` 和 `litePages`。

根站只检出本次公开快照。2026-12-20 从[已验收的 #195 站点](https://github.com/huarunwin/huarunwin.github.io/actions/runs/50586162111)补齐 119 张旧图，与原有 54 张一起存入 archive/app-screenshots。archive.sha256 固定 173 张原图的摘要。历史截图仅在页面引用时发布，当前快照优先。以后新增的旧图引用可从上一次根站的已核验清单按原路径恢复，校验清单与原图的 SHA-256，禁止重定向。无法验证或缺图时中止上传。定期将新增的长期引用原图及其摘要从已确认的 Pages 成品归入 archive。可查看[线上图片清单](https://huarunwin.github.io/_pages/images.sha256)及回执的 imageManifestSha256、archivedImages、recoveredImages、missingImageReferences。

部分克隆只批量预取页面实际引用的历史图片。批量请求失败时，由 Git 按固定对象 ID 读取本地内容，缺失的对象按需取回。发布器核验每张历史图片的 Git 对象 ID 和写出文件的 SHA-256；指定对象无法读取或内容不符时，构建失败，不替换为其他版本的图片。

本地验证使用 Node.js 22 或更新版本。安装依赖后运行 `npm test`。用公开镜像浅检出目标版本，再运行 `npm run build -- <镜像目录> <空输出目录> <镜像完整提交SHA> <本仓库完整提交SHA>` 即可生成该版本的页面和图片。

镜像确认后，主站可通过 `workflow_dispatch` 携带 `mirror_sha` 唤醒本工作流。输入只用于标识触发来源，排队期间有新提交时始终以本仓 codex/site-snapshot 为准。发布后独立读取线上回执，核对镜像和阅读站提交、页面数、图片数及缺失引用。短暂缓存延迟只重试读取。

每次发布时，独立只读任务用正式版 v0.10.0 解析器核对同一快照与实际 Pages 上传包的所有卡片、详情、版本和附件。另用已发布的 v0.9.1 解析原始镜像并逐项比较。旧客户端在单个应用超过 10 个版本时只能读取前 10 条，单独报告缺失数量和警告。v0.10.0 仍须完整匹配全部资料。运行时只读取公开 HTML，不执行镜像中的程序。核验失败标记该工作流失败，不阻止阅读站本身上线。更新客户端解析版本时同时调整 checkout 的固定提交和 Dart 版本。

### Feed 分页快照

存在 `_reader/feed-v1.json` 时，构建从同次镜像读取分类总数和各页摘要，在转换链接前恢复 Feed 列表的计数和 vinext 数据。逐页比对主站原始 HTML 的 SHA-256，遇到不匹配、缺页或损坏的数据即停止构建。此文件不随阅读站发布，浏览器无需额外请求。旧快照无需转换。

## 独立年报

`https://huarunwin.github.io/annual/` 及全部子路径保留给独立的 GitHub Pages 项目站 `huarunwin/annual`。阅读站可以提供普通入口，不在本仓库构建或发布年报，不从主站镜像恢复旧版年报页面或图片。年报更新与回滚不触发阅读站重建。

## 栏目阅读站

`src/project.mjs` 供应用、机场、动态和百科项目固定到已验收的根站提交。每个项目只接收自己独立的数据分支。输入记录原公开快照版本，索引只列允许在阅读站使用的路径。生成前复核全部 Git 文件标识，保留主站规范链接、同域正文链接和共享图片。项目只输出对应目录的相对路径，例如机场详情从 `jichang/demo.html` 生成 `demo/index.html`，GitHub Pages 添加项目路径。首页保留在根地址，`/apps/` 也可打开应用目录。

2026-12-27 在已发布的 `94e5d82e` 上重新核验图片清单，按原始 SHA-256 归档 11 张 Litsail 和 Orbit X 的旧图，共 184 张。构建遇到新缺图继续中止，不能省略图片检查。

应用项目将同一份首页放在 `/apps/`。目录筛选保留这个前缀，连续搜索只更新当前记录。手机详情从站内进入时优先返回上一页，直接打开时回到应用目录。品牌首页仍指向根站，规范链接指向主站。核对适配器时分别检查带搜索词返回、滚动恢复、直接打开和静态 HTML 中的返回地址。
