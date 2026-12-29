# 官网与下载部署

「蹬了么」的官网和下载都是静态文件。用户电脑直接向公告来源发起请求，网站不负责监听和推送，也不接收个人额度。官网可独立更新，发布安装包时才更新下载清单。

| 用途 | 地址 | Nginx 目录 |
| --- | --- | --- |
| 官网与指南 | [reset.msfpswlai.cn](https://reset.msfpswlai.cn/) | `/srv/yuke/current` 指向某个 `releases/` 子目录 |
| 下载清单 | [dl.msfpswlai.cn/reset/latest.json](https://dl.msfpswlai.cn/reset/latest.json) | `/srv/yuke/downloads/reset/latest.json` |
| 轻量版文件 | `https://dl.msfpswlai.cn/reset/lite/v1.2.1/` 下的 ZIP 和 SHA256SUMS.txt | `/srv/yuke/downloads/reset/lite/v1.2.1/` |
| 原版文件 | `https://dl.msfpswlai.cn/reset/v1.2.1/` 下的 ZIP 和 SHA256SUMS.txt | `/srv/yuke/downloads/reset/v1.2.1/` |

## 本地构建

在仓库根目录运行以下命令。推荐 Node.js 22.12 以上版本。只构建官网时，安装 preview 依赖并运行 `npm run site:build` 即可。

```sh
npm ci
npm --prefix preview ci
npm test
npm run site:build
npm run package:lite
# 将两个平台各自构建的 ZIP 汇集到 dist/lite/ 后运行
npm run release:stage
```

- `dist/site/` 是线上版本，读取下载域名的清单。清单无效或缺少任一平台时，官网隐藏下载按钮。可用环境变量 `YUKE_DOWNLOAD_BASE` 指定其他 HTTPS 地址，路径以 `/reset` 结尾，官网与清单构建时使用同一值。
- `npm run docs:build` 单独生成桌面应用的离线指南，打包脚本会自动执行。离线指南无需连接下载域名。
- 使用 Rust 分别在 Apple 芯片 Mac 和 Windows x64 构建[轻量版](../README.md#构建轻量版)。将 `ResetYet-Lite-<版本>-macOS-arm64.zip` 和 `ResetYet-Lite-<版本>-Windows-x64.zip` 放在 `dist/lite/` 后运行 `release:stage`。生成的 `dist/downloads/reset/latest.json` 会指向 `lite/v<版本>/`，原版目录保持不变。本地命令不会上传文件。
- Mac 版使用临时签名，尚未经过 Apple 公证。Windows x64 版未经签名。下载后可在解压前用 `shasum -a 256 文件名.zip` 或 PowerShell 的 `Get-FileHash -Algorithm SHA256 文件名.zip` 对照 SHA256SUMS.txt。

官网默认展示清单中的轻量版，下载区另提供原版 1.2.1。更新已有下载站时，请先按 [Nginx 配置](nginx.conf.example) 加入轻量版路径并保留原版规则。原版 1.2.1 和轻量版 1.2.1 各有独立的校验文件。后续发布请递增版本号。

## 首次部署到 Linux

1. 将官网和下载子域名的 A 记录指向同一台服务器。在已有 Nginx 上为两个域名新增独立配置。先检查其他站点是否已占用这两个名字。自建时请替换配置中的域名、证书路径、下载地址和允许的跨域来源。
2. 在 `/srv/yuke` 下为部署用户准备可写的 `releases/` 和 `downloads/reset/`。将 `dist/site/` 的内容复制到新的版本目录，确认有首页和 `guide/start.html`，再把 `current` 软链接切到该目录。确保 Nginx 用户能读文件并能进入沿途目录。
3. 将下载包和校验文件复制到版本目录，先在目录内运行 `sha256sum -c SHA256SUMS.txt`。每个 ZIP 文件均用 `unzip -tq` 检查。发布新版本时始终最后替换 `latest.json`，保留旧目录，避免已打开的页面下载失败。
4. 如需签发证书，使用 [HTTP 验证配置](nginx-bootstrap.conf.example)，创建可读目录 `/var/www/yuke-acme/.well-known/acme-challenge/`，放入测试文件。确认两个域名从公网均能直接读到该文件。验证失败时检查 DNS、端口和服务商的访问提示。
5. 使用 Certbot 的 webroot 模式为两个域名签发一张证书。然后用[正式配置](nginx.conf.example)替换验证配置。每次修改后先运行 `sudo nginx -t`，通过后再运行 `sudo systemctl reload nginx`。启用证书自动续期并在续期后重新加载 Nginx。
6. 验证首页、指南、清单和校验文件均可从公网读取。浏览器读取清单需要响应包含 `Access-Control-Allow-Origin: https://reset.msfpswlai.cn`。下载站只开放清单、版本包和校验文件，根路径返回 404 属正常行为。

```sh
sudo certbot certonly --webroot -w /var/www/yuke-acme \
  --cert-name reset.msfpswlai.cn -d reset.msfpswlai.cn -d dl.msfpswlai.cn
curl -fsSI https://reset.msfpswlai.cn/
curl -fsSI https://reset.msfpswlai.cn/guide/start.html
curl -fsSI -H 'Origin: https://reset.msfpswlai.cn' https://dl.msfpswlai.cn/reset/latest.json
```

## 用 GitHub Actions 更新

工作流默认只进行测试和构建。先在仓库设置中配置部署环境及凭据，再按需开启仓库级 Actions 变量。不要把凭据放进源码、构建参数或公开日志。

| 仓库变量 | 开启后的行为 |
| --- | --- |
| `YUKE_SITE_ENABLED=true` | main 分支有提交或手动运行网站工作流时，通过 SSH 发布官网。拉取请求只验证和构建。 |
| `YUKE_SERVER_DOWNLOADS_ENABLED=true` | 推送匹配版本的标签时，通过 SSH 发布到下载站。 |
| `YUKE_COS_ENABLED=true` | 可选的 COS 发布方式，与上一项互斥。 |
| `YUKE_DOWNLOAD_BASE` | 默认 `https://dl.msfpswlai.cn/reset`，使用默认值可不填。 |

- 官网使用 `website` 环境，版本发布使用 `downloads` 环境。按分支和版本标签限制部署来源。通过 SSH 部署的环境分别配置 Secrets，名称为 `SITE_HOST`、`SITE_USER`、`SITE_SSH_KEY` 和 `SITE_KNOWN_HOSTS`。可选 `SITE_PORT`，默认 22。使用仅能写项目目录的非 root 用户和专用部署密钥。主机公钥应通过可信渠道核对，服务器需提供 Bash、GNU tar、coreutils、flock、Python 3。保留本地管理密钥供管理员使用。
- [官网工作流](../.github/workflows/site.yml)先构建并归档，再在独立目录解压，检查通过后切换软链接。回滚时将 `current` 切回保留的上一版目录。
- [客户端工作流](../.github/workflows/release.yml)支持手动试构建。正式发布时先同步更新根目录版本、`lite/Cargo.toml`、两个锁文件和 [notes.json](notes.json)，提交后再推送相应的 `v主版本.次版本.修订号` 标签。工作流会核验版本、压缩包和下载文件，最后更新清单。已发布的版本不可覆盖。网站读取新清单即可显示新版，无需为下载链接再次构建。
- 如果后续迁移到腾讯云 COS，先复制 `reset/` 下的全部对象，配置自定义域名、证书、清单跨域访问和公开读取。按 COS 提示配置下载域名的 CNAME，切换发布开关。为 `downloads` 环境单独配置 `COS_BUCKET`、`COS_REGION`、`COS_SECRET_ID` 和 `COS_SECRET_KEY`，权限仅覆盖所需目录。官网和客户端无需修改。
