# 华润赢静态阅读站

[打开阅读站](https://huarunwin.github.io/) · [华润赢主站](https://huarun.win/) · [查看同步记录](https://github.com/huarunwin/huarunwin.github.io/actions/workflows/pages.yml)

本仓库维护 GitHub Pages 的发布配置。网站内容来自 [huarunwin-static](https://github.com/huarunwin/huarunwin-static) 已公开的 `main` 快照。首页、应用、机场、VPS、文章、动态、百科和相关资料可以在 Pages 上浏览。图片由主站的静态资源服务提供，购买、纠错和账户功能使用主站。作品和第三方素材沿用原有权利声明。

GitHub 托管运行器每 15 分钟检查一次镜像，实际运行时间由 GitHub 调度。工作流按固定的镜像提交生成站点，并与[线上版本记录](https://huarunwin.github.io/mirror-version.json)比较。镜像和本站发布代码的提交都相同时跳过构建。需要立即检查或在失败后重试时，在 Actions 中选择 **Publish the reading site → Run workflow**。已上线版本在下一次成功部署时更新。

发布器根据公开页面路径选择 HTML 及浏览器所需的脚本、样式、字体和目录索引。页面保留主站的 canonical，站内阅读链接支持直接打开和刷新。镜像中部分详情页已为原生客户端精简，阅读站直接显示这些页面的 HTML 正文。GitHub Pages 使用本仓库自带的 `GITHUB_TOKEN` 和 OIDC 发布，主站和客户端镜像的发布流程各自独立。

本地验证使用 Node.js 22 或更新版本。安装依赖后运行 `npm test`。以公开镜像某个提交的检出目录作输入，运行 `npm run build -- <镜像目录> <空输出目录> <镜像完整提交SHA> <本仓库完整提交SHA>` 可以生成同样的公开文件。
