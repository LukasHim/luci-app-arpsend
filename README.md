# luci-app-arpsend

OpenWrt LuCI 应用：在指定接口上发送自定义 ARP 报文（用于更新目标主机 ARP 表），并对接口所在的 IPv4 网段做 ARP 扫描。

所有 ARP 操作均由 `arp-scan` 完成：

- 扫描接口所在 IPv4 网段。
- 构造并发送自定义 ARP 帧（可自定义源/目标 MAC、ARP 字段）。
- 主动解析网关 MAC。
- 使用多组自定义 ARP 请求进行系统指纹（system fingerprint）探测。

## 功能

- **接口选择**：默认按 `*wanmac1`、`*wanmac0`、`*wan` 的顺序匹配接口（`*` 为通配符），并优先选择同时有 IPv4 地址与网关的接口；无匹配时退回第一个接口。自动读取接口的 MAC、IPv4 地址与掩码、网关地址与网关 MAC。
- **扫描 IPv4 网段**：使用 `arp-scan --localnet` 对接口所在网段进行 ARP 扫描，列出发回应答的主机 IP / MAC / 厂商，并自动逐台查询系统指纹。
- **厂商解码**：使用 `arp-scan` 的 `${vendor}` 字段输出 MAC 厂商（需要 `arp-scan-database` 提供 IEEE OUI 数据库），在扫描结果表格的“厂商”列显示。
- **系统指纹**：扫描结果新增“系统指纹”列，使用与 `arp-fingerprint` 相同的多组 ARP 探测方式（全部通过 `arp-scan`，单播到目标 MAC），显示匹配到的操作系统类型；也可点击行内“指纹”按钮重新查询。
- **源默认值**：源 IP / 源 MAC 默认填入接口读取到的网关地址与网关 MAC。
- **源 MAC 快捷选项**：源 MAC 输入框右侧提供“使用网关 MAC”和“使用接口 MAC”按钮。
- **目标填充**：目标 IP 输入框绑定 `<datalist>`，候选项来自扫描结果；输入或选择扫描结果中的 IP 时自动填充目标 MAC（也可从结果表格点击“填充”）。
- **启动 / 停止**：发送任务改为“启动 / 停止”后台任务，页面日志实时流式刷新。
- **发送模式**
  - `spoof`：按填写的源 IP / 源 MAC、目标 IP / 目标 MAC 发送 ARP 报文。
    - 现代 Windows / Linux 会忽略主动发送的 ARP Reply，但会用 ARP Request 中的 sender 信息更新/创建 ARP 缓存，因此默认 `--arpop=1`（ARP Request）以确保目标 ARP 表生效。
  - `ban`：先按发送间隔连续发送以太网目标 MAC 与 ARP target MAC 全为 `00:00:00:00:00:00` 的报文；结束时是否补发还原报文由“结束时还原”控制（默认启用，关闭则不发）。
    - 附加选项“同时将 ARP 源 MAC 置零”：ban 阶段把 sender MAC 也写成 `00:00:00:00:00:00`。
  - 两种模式统一使用“持续时间(秒)”和“发送间隔(秒)”：持续时间为 `0` 表示无限（直到点击“停止”），发送间隔最小 1 秒。
- **ARP 操作码（`--arpop`）**：全局选项，默认 `1`（Request），可填 `1`–`255`，spoof / ban 及结束时还原帧共用。
- **结束时还原**：附加选项，默认启用；任务结束（或点击停止）后先解析源 IP 的真实 MAC，再补发一帧源 IP → 真实 MAC 的正式报文以还原目标 ARP 表。若解析不到真实 MAC 则跳过。

## 目录结构

```
luci-app-arpsend/
├── Makefile                                   # 单包构建（安装脚本与 LuCI 文件）
├── README.md
├── htdocs/luci-static/resources/view/arpsend/main.js   # LuCI 页面（JS 视图）
├── root/usr/sbin/arpsend                      # Shell 后端：调用 arp-scan、指纹探测、任务启动与停止
├── root/usr/share/luci/menu.d/luci-app-arpsend.json    # 菜单：网络 -> ARP 工具
└── root/usr/share/rpcd/acl.d/luci-app-arpsend.json     # 允许经 rpcd 执行 /usr/sbin/arpsend
```

## 编译

把 `luci-app-arpsend` 放入 OpenWrt SDK 的 `package/` 目录（或作为本地 feed），然后：

```sh
make menuconfig      # LuCI -> Applications -> luci-app-arpsend
make package/luci-app-arpsend/compile V=s
```

产物在 `bin/packages/<arch>/base/` 下（25.12 为 `.apk`）。

依赖：`luci-base`、`rpcd-mod-file`、`arp-scan`、`arp-scan-database`（由包依赖自动拉取），需要 OpenWrt 21.02 及以上（JS 版 LuCI 视图）。

也可以把 `luci-app-arpsend` 目录直接放进固件源码的 `package/` 中随固件一起编译。

### GitHub Actions 自动编译

仓库已包含 `.github/workflows/build-luci-app-arpsend.yml`，使用官方 `openwrt/gh-action-sdk@v11` 在 OpenWrt SDK 容器内编译，无需本地安装交叉编译环境。

- **触发方式**：推送到 `main`（改动 `Makefile`、`htdocs/`、`root/` 或 workflow 时）、提交 PR，或到 GitHub 仓库的 **Actions → Build luci-app-arpsend → Run workflow** 手动触发。
- **编译矩阵**：OpenWrt `25.12.6` × `aarch64_cortex-a53`。
- **下载产物**：artifact 名称为 `luci-app-arpsend-25.12.6-aarch64_cortex-a53`。任务失败时还会上传 `logs-25.12.6-aarch64_cortex-a53` 便于排查。

## 安装

```sh
apk add --allow-untrusted ./luci-app-arpsend-*.apk
```

安装后重启 rpcd 以加载新的 ACL：

```sh
/etc/init.d/rpcd restart
```

刷新 LuCI 页面后，在 **网络 → ARP 工具** 中打开。

> 页面上的 `fs.exec` 通过 rpcd 的 `file.exec` 调用 `/usr/sbin/arpsend`，需要 root 会话（LuCI 管理员登录）。

## 页面使用

1. **接口**：下拉选择接口（默认依次匹配 `*wanmac1`、`*wanmac0`、`*wan`，优先选择有 IPv4 与网关的接口），下方显示读取到的 MAC、IP/掩码、网关、网关 MAC。
2. **扫描 IPv4 网段**：点击“扫描网段”，结果出现在表格中（含 IP、MAC、厂商、系统指纹），并同步到“目标 IP”的自动补全列表；扫描完成后会自动查询各主机的系统指纹。
3. **源 IP / 源 MAC**：默认填入接口读取到的网关和网关 MAC；右侧可点击“使用网关 MAC”或“使用接口 MAC”快速切换源 MAC。
4. **目标 IP / 目标 MAC**：手动输入或从下拉候选中选择；若该 IP 在扫描结果中，目标 MAC 会自动填充；也可以点结果行的“填充”同时填入目标 IP 和目标 MAC。
5. **模式 / 参数**：spoof / ban 共用“持续时间(秒)”（默认 0 = 无限）、“发送间隔(秒)”（默认 1）和“ARP 操作码 (--arpop)”（默认 1）；“附加”中“结束时还原”默认勾选，“同时将 ARP 源 MAC 置零”仅在 ban 模式显示。
6. 点击“启动”开始发送，页面日志区每 0.5 秒拉取 `/tmp/arpsend.log` 流式显示；点击“停止”终止后台任务（结束时若启用“结束时还原”会补发源 IP 真实 MAC 的报文）。

## 命令行用法

```sh
# 列出接口（JSON）
/usr/sbin/arpsend interfaces

# 读取接口信息（JSON，必要时通过 arp-scan 主动解析网关 MAC）
/usr/sbin/arpsend info wanmac1

# 扫描接口所在 IPv4 网段（JSON 数组：[{"ip":"...","mac":"...","vendor":"..."}, ...]）
/usr/sbin/arpsend scan wanmac1

# 查询指定 IP 的系统指纹（JSON，可附带扫描到的 MAC 以避免广播探测）
/usr/sbin/arpsend fingerprint wanmac1 192.168.2.20 aa:bb:cc:dd:ee:ff

# 启动 spoof：持续 1 秒、间隔 1 秒（共 1 帧），结束后还原源 IP 的真实 MAC
/usr/sbin/arpsend start --iface wanmac1 \
    --src-ip 192.168.2.20 --src-mac dd:dd:dd:dd:dd:dd \
    --dst-ip 192.168.2.1  --dst-mac cc:cc:cc:cc:cc:cc \
    --mode spoof --duration 1 --interval 1 --arpop 1 --restore 1

# 启动 spoof：无限发送（duration 为 0 或省略），直到 stop
/usr/sbin/arpsend start --iface wanmac1 \
    --src-ip 192.168.2.20 --src-mac dd:dd:dd:dd:dd:dd \
    --dst-ip 192.168.2.1  --dst-mac cc:cc:cc:cc:cc:cc \
    --mode spoof --duration 0

# 启动 ban：无限持续（duration 为 0 或省略），间隔 1 秒
/usr/sbin/arpsend start --iface wanmac1 \
    --src-ip 192.168.2.20 --src-mac dd:dd:dd:dd:dd:dd \
    --dst-ip 192.168.2.1  --dst-mac cc:cc:cc:cc:cc:cc \
    --mode ban --duration 0 --interval 1 --arpop 1

# ban + 源 MAC 置零 + 关闭结束时还原
/usr/sbin/arpsend start ... --mode ban --duration 0 --zero-sha --restore 0

# 停止任务
/usr/sbin/arpsend stop

# 查询运行状态并输出完整日志（首行 running/stopped，其余为日志）
/usr/sbin/arpsend poll
```

### 报文构造说明

- `spoof` 帧：以太网目的 = `--dst-mac`，以太网源 = `--src-mac`，ARP 操作码 = `--arpop`（默认 1），`sha/spa` = `--src-mac/--src-ip`，`tha/tpa` = `--dst-mac/--dst-ip`。
- `ban` 第一阶段（`--duration` 秒，按 `--interval` 间隔循环）：以太网目的 = `tha` = `00:00:00:00:00:00`，ARP 操作码 = `--arpop`，以太网源与 `spa/tpa` 保持不变；加 `--zero-sha` 时 `sha` 也置零。
- 结束时还原（`--restore 1`，默认）：解析 `--src-ip` 的真实 MAC，并用该 MAC 作为 `sha`、接口 MAC 作为以太网源，向 `--dst-ip/--dst-mac` 补发一帧 ARP 操作码为 `--arpop` 的正式报文。

### 其它细节

- 扫描、发送报文、网关 MAC 解析和系统指纹探测均由 `arp-scan` 完成；扫描使用 `--localnet --format='${ip}\t${mac}\t${vendor}\n'`，输出经解析为 JSON。
- 网关从 `/proc/net/route` 中该接口的默认路由（`Destination=00000000` 且带 `RTF_GATEWAY`）按最小 metric 选取；网关 MAC 优先取 `/proc/net/arp`，取不到时通过 `arp-scan` 主动探测。
- 系统指纹探测会向目标发送多组非标准 ARP 请求（单播到目标 MAC），可能对网络栈实现不健壮的主机造成干扰，并可能在目标 ARP 表中留下探测用的临时条目（如 `1.0.0.1`）。
- 发送任务在后台运行，PID 保存在 `/tmp/arpsend.pid`，日志写入 `/tmp/arpsend.log`（最多保留最近 100 行）；页面通过 `poll` 子命令流式获取日志。
- 发送原始帧需要 `CAP_NET_RAW`（root）。
- `持续时间(秒)` 为 `0` 时表示无限持续；非 0 时按填写时长执行。发送间隔最小为 1 秒。

## 注意

ARP 欺骗 / 断网会影响同网段主机的通信，请只在本人拥有或获得明确授权管理的网络中使用。
