# luci-app-arpsend

OpenWrt LuCI 应用：在指定接口上发送自定义 ARP 应答报文，并对接口所在的 IPv4 网段做 ARP 扫描。

## 功能

- **接口选择**：默认 `wanmac1`（若设备上不存在则退回 `wan` 或第一个接口），自动读取接口的 MAC、IPv4 地址与掩码、网关地址与网关 MAC。
- **扫描 IPv4 网段**：按接口读取到的 IP 与掩码计算网段，对该网段进行 ARP 扫描（RFC 826 请求 + 收集应答），列出发回应答的主机 IP / MAC。
- **源 IP 自动补全**：源 IP 输入框绑定 `<datalist>`，候选项来自扫描结果；输入或选择扫描结果中的 IP 时自动填充源 MAC（也可从结果表格点击“填充”）。
- **目标默认值**：目标 IP 默认为接口读取到的网关地址，目标 MAC 默认为网关 MAC。
- **发送模式**
  - `spoof`：按填写的源 IP / 源 MAC、目标 IP / 目标 MAC 发送 ARP reply，可设置发送次数（默认 1 次）。
  - `ban`：先以 1 秒间隔连续发送以太网目标 MAC 与 ARP target MAC 全为 `00:00:00:00:00:00` 的 ARP reply（默认持续 5 秒），结束时再使用填写的目标 MAC 发送一帧正式报文。
    - 附加选项“同时将 ARP 源 MAC 置零”：ban 阶段把 ARP reply 中的 sender MAC 也写成 `00:00:00:00:00:00`（用于让网关把该 IP 的流量丢弃）。

## 目录结构

```
luci-app-arpsend/
├── Makefile                                   # 单包构建（同时编译 C 工具并安装 LuCI 文件）
├── README.md
├── htdocs/luci-static/resources/view/arpsend/main.js   # LuCI 页面（JS 视图）
├── root/usr/share/luci/menu.d/luci-app-arpsend.json    # 菜单：网络 -> ARP 工具
├── root/usr/share/rpcd/acl.d/luci-app-arpsend.json     # 允许经 rpcd 执行 /usr/sbin/arpsend
└── src/arpsend.c                              # C 后端：发包 / 扫描 / 读取接口信息
```

## 编译

把 `luci-app-arpsend` 放入 OpenWrt SDK 的 `package/` 目录（或作为本地 feed），然后：

```sh
make menuconfig      # LuCI -> Applications -> luci-app-arpsend
make package/luci-app-arpsend/compile V=s
```

产物在 `bin/packages/<arch>/base/` 下（23.05 / 24.10 为 `.ipk`，25.12 为 `.apk`）。

依赖：`luci-base`、`rpcd-mod-file`（由包依赖自动拉取），需要 OpenWrt 21.02 及以上（JS 版 LuCI 视图）。

也可以把 `luci-app-arpsend` 目录直接放进固件源码的 `package/` 中随固件一起编译。

### GitHub Actions 自动编译

仓库已包含 `.github/workflows/build-luci-app-arpsend.yml`，使用官方 `openwrt/gh-action-sdk@v11` 在 OpenWrt SDK 容器内编译，无需本地安装交叉编译环境。

- **触发方式**：推送到 `main`（改动 `Makefile`、`src/`、`htdocs/`、`root/` 或 workflow 时）、提交 PR，或到 GitHub 仓库的 **Actions → Build luci-app-arpsend → Run workflow** 手动触发。
- **编译矩阵**：OpenWrt `23.05.6`、`24.10.8`、`25.12.6` × `x86_64`、`aarch64_cortex-a53`、`mipsel_24kc`、`arm_cortex-a7_neon-vfpv4`，共 12 个包。
- **下载产物**：每个任务会生成一个 artifact，名称为 `luci-app-arpsend-<release>-<arch>`。23.05 / 24.10 为 `.ipk`，25.12（默认 APK）为 `.apk`。任务失败时还会上传 `logs-<release>-<arch>` 便于排查。

## 安装

按固件版本选择安装命令：

```sh
opkg install luci-app-arpsend_*.ipk                        # 23.05 / 24.10
apk add --allow-untrusted ./luci-app-arpsend-*.apk        # 25.12（默认使用 APK）
```

安装后重启 rpcd 以加载新的 ACL：

```sh
/etc/init.d/rpcd restart
```

刷新 LuCI 页面后，在 **网络 → ARP 工具** 中打开。

> 页面上的 `fs.exec` 通过 rpcd 的 `file.exec` 调用 `/usr/sbin/arpsend`，需要 root 会话（LuCI 管理员登录）。

## 页面使用

1. **接口**：下拉选择接口（默认 `wanmac1`），下方显示读取到的 MAC、IP/掩码、网关、网关 MAC。
2. **扫描 IPv4 网段**：点击“扫描网段”，结果出现在表格中，并同步到“源 IP”的自动补全列表。
3. **源 IP**：手动输入或从下拉候选中选择；若该 IP 在扫描结果中，源 MAC 会自动填充；也可以点结果行的“填充”同时填入源 IP 和源 MAC。
4. **目标 IP / 目标 MAC**：已默认填入接口读取到的网关和网关 MAC，可修改。
5. **模式**：
   - `spoof`：显示“发送次数”（1–100）。
   - `ban`：显示“持续时间(秒)”（1–20，默认 5）和“同时将 ARP 源 MAC 置零”复选框。
6. 点击“发送 ARP 应答”，执行完成后日志区显示 `arpsend` 输出。ban 模式会按持续时间阻塞页面直到结束。

## 命令行用法

```sh
# 列出接口（JSON）
/usr/sbin/arpsend interfaces

# 读取接口信息（JSON，必要时会主动 ARP 解析网关 MAC，最多约 3 秒）
/usr/sbin/arpsend info wanmac1

# 扫描接口所在 IPv4 网段（JSON 数组：[{"ip":"...","mac":"..."}, ...]）
/usr/sbin/arpsend scan wanmac1

# spoof：发送 1 帧 ARP reply
/usr/sbin/arpsend send --iface wanmac1 \
    --src-ip 192.168.2.20 --src-mac dd:dd:dd:dd:dd:dd \
    --dst-ip 192.168.2.1  --dst-mac cc:cc:cc:cc:cc:cc \
    --mode spoof --count 1 --interval 1

# ban：每秒 1 帧全零目标 MAC，默认 5 秒，最后用填写的目标 MAC 补发 1 帧
/usr/sbin/arpsend send --iface wanmac1 \
    --src-ip 192.168.2.20 --src-mac dd:dd:dd:dd:dd:dd \
    --dst-ip 192.168.2.1  --dst-mac cc:cc:cc:cc:cc:cc \
    --mode ban --duration 5

# ban + 源 MAC 置零
/usr/sbin/arpsend send ... --mode ban --duration 5 --zero-sha
```

### 报文构造说明

- `spoof` 帧：以太网目的 = `--dst-mac`，以太网源 = `--src-mac`，ARP 操作码 = reply，`sha/spa` = `--src-mac/--src-ip`，`tha/tpa` = `--dst-mac/--dst-ip`。
- `ban` 第一阶段（`--duration` 秒，每秒 1 帧）：以太网目的 = `tha` = `00:00:00:00:00:00`，以太网源与 `spa/tpa` 保持不变；加 `--zero-sha` 时 `sha` 也置零。
- `ban` 第二阶段（最后 1 帧）：以太网目的 = `tha` = `--dst-mac`，其余同上。

### 其它细节

- 扫描最多处理 4096 个地址（约 /20）；更大的网段会从前 4096 个地址开始扫描并在 stderr 给出提示。
- 扫描做两轮：第一轮广播请求全部目标，第二轮只补发未应答的目标，每轮收集 1.2 秒。
- 网关从 `/proc/net/route` 中该接口的默认路由（`Destination=00000000` 且带 `RTF_GATEWAY`）按最小 metric 选取；网关 MAC 优先取 `/proc/net/arp`，取不到时主动发 ARP 请求等待应答。
- 发送原始帧需要 `CAP_NET_RAW`（root）。
- `ban` 时长上限 20 秒，避免超过 rpcd `file.exec` 的默认执行超时；命令行 `--duration` 更大时会被自动截断并提示。

## 注意

ARP 欺骗 / 断网会影响同网段主机的通信，请只在本人拥有或获得明确授权管理的网络中使用。
