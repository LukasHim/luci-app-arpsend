'use strict';
'require view';
'require fs';

var CMD = '/usr/sbin/arpsend';

function ipOk(v) {
	var p = String(v == null ? '' : v).split('.');

	if (p.length !== 4)
		return false;

	for (var i = 0; i < 4; i++) {
		if (!/^[0-9]{1,3}$/.test(p[i]) || +p[i] > 255)
			return false;
	}

	return true;
}

function macOk(v) {
	return /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i.test(String(v == null ? '' : v));
}

function errText(e) {
	if (!e)
		return '';
	if (e.name && e.message)
		return e.name + ': ' + e.message;
	return String(e);
}

function parseJSON(text, fallback) {
	try {
		return JSON.parse(text);
	} catch (e) {
		return fallback;
	}
}

function row(title, content, desc) {
	var kids = Array.isArray(content) ? content.slice() : [ content ];

	if (desc)
		kids.push(E('div', { 'class': 'cbi-value-description' }, desc));

	return E('div', { 'class': 'cbi-value' }, [
		E('label', { 'class': 'cbi-value-title' }, title),
		E('div', { 'class': 'cbi-value-field' }, kids)
	]);
}

return view.extend({
	load: function() {
		return fs.exec(CMD, [ 'interfaces' ]).then(function(res) {
			return parseJSON((res && res.stdout) || '', []);
		}).catch(function() {
			return [];
		});
	},

	pickIface: function() {
		var names = (this.ifaces || []).map(function(i) { return i.name; });

		if (names.indexOf('wanmac1') >= 0)
			return 'wanmac1';
		if (names.indexOf('wan') >= 0)
			return 'wan';
		return names.length ? names[0] : 'wanmac1';
	},

	render: function(ifaces) {
		var self = this;

		self.ifaces = Array.isArray(ifaces) ? ifaces : [];
		self.hostMap = Object.create(null);
		self.current = null;

		var logEl = E('pre', {
			'class': 'arpsend-log',
			'style': 'margin:0;padding:8px 10px;max-height:240px;overflow:auto;' +
			         'background:#f4f4f4;border:1px solid #d9d9d9;border-radius:4px;' +
			         'font-size:12px;line-height:1.5;white-space:pre-wrap;'
		}, _('就绪'));

		function setLog(text) {
			logEl.textContent = text;
			logEl.scrollTop = logEl.scrollHeight;
		}

		/* ---------- interface ---------- */

		var ifaceSel = E('select', { 'class': 'cbi-input-select' });

		self.ifaces.forEach(function(it) {
			var label = it.name + (it.ip ? '  (' + it.ip + '/' + it.prefix + ')' : '');
			ifaceSel.appendChild(E('option', { 'value': it.name }, label));
		});

		if (!self.ifaces.length)
			ifaceSel.appendChild(E('option', { 'value': 'wanmac1' }, 'wanmac1'));

		ifaceSel.value = self.pickIface();

		var refreshBtn = E('button', { 'class': 'cbi-button cbi-button-neutral' }, _('刷新'));
		var infoEl = E('div', { 'class': 'arpsend-info' }, _('读取中…'));

		function renderInfo(it) {
			var lines = [
				[ _('接口'), it.name || '-' ],
				[ 'MAC', it.mac || _('未知') ],
				[ 'IPv4', it.ip ? it.ip + '/' + it.prefix : _('无 IPv4 地址') ],
				[ _('网关'), it.gateway || _('未知') ],
				[ _('网关 MAC'), it.gateway_mac || _('未知') ]
			];

			while (infoEl.firstChild)
				infoEl.removeChild(infoEl.firstChild);

			lines.forEach(function(l) {
				infoEl.appendChild(E('div', {}, [
					E('span', { 'style': 'display:inline-block;min-width:6.5em;color:#666;' }, l[0] + ':'),
					' ',
					String(l[1])
				]));
			});
		}

		/* ---------- send form ---------- */

		var ipList = E('datalist', { 'id': 'arpsend-ip-list' });

		var spa = E('input', {
			'type': 'text', 'class': 'cbi-input-text', 'list': 'arpsend-ip-list',
			'placeholder': '192.168.1.100', 'autocomplete': 'off'
		});
		var sha = E('input', {
			'type': 'text', 'class': 'cbi-input-text',
			'placeholder': '00:11:22:33:44:55', 'autocomplete': 'off'
		});
		var tpa = E('input', {
			'type': 'text', 'class': 'cbi-input-text',
			'placeholder': '192.168.1.1', 'autocomplete': 'off'
		});
		var tha = E('input', {
			'type': 'text', 'class': 'cbi-input-text',
			'placeholder': '00:11:22:33:44:55', 'autocomplete': 'off'
		});

		var modeSel = E('select', { 'class': 'cbi-input-select' }, [
			E('option', { 'value': 'spoof' }, 'spoof — ' + _('发送伪造 ARP 应答')),
			E('option', { 'value': 'ban' }, 'ban — ' + _('先发全零目标 MAC，结束时补发正式报文'))
		]);

		var useGwMacBtn = E('button', {
			'type': 'button', 'class': 'cbi-button cbi-button-neutral'
		}, _('使用网关 MAC'));
		var useIfaceMacBtn = E('button', {
			'type': 'button', 'class': 'cbi-button cbi-button-neutral'
		}, _('使用接口 MAC'));

		var countInp = E('input', {
			'type': 'number', 'class': 'cbi-input-text',
			'value': '0', 'min': '0', 'step': '1'
		});
		var durationInp = E('input', {
			'type': 'number', 'class': 'cbi-input-text',
			'value': '0', 'min': '0', 'step': '1'
		});
		var zeroSha = E('input', { 'type': 'checkbox' });

		var countRow = row(_('发送次数'), countInp, _('spoof 模式下发送的报文数量，0 表示无限次（直到点击停止）'));
		var durationRow = row(_('持续时间(秒)'), durationInp, _('ban 模式下以 1 秒间隔发送全零目标 MAC 报文的时长，0 表示无限持续（直到点击停止）'));
		var zeroShaRow = row(_('附加'), E('label', { 'class': 'cbi-checkbox' }, [
			zeroSha,
			' ',
			_('同时将 ARP 源 MAC 置为 00:00:00:00:00:00')
		]), _('部分场景下让网关彻底丢弃该 IP 的流量'));

		var startBtn = E('button', { 'type': 'button', 'class': 'cbi-button cbi-button-negative' }, _('启动'));
		var stopBtn = E('button', { 'type': 'button', 'class': 'cbi-button cbi-button-neutral', 'disabled': 'disabled' }, _('停止'));

		function updateMode() {
			var ban = (modeSel.value === 'ban');

			countRow.style.display = ban ? 'none' : '';
			durationRow.style.display = ban ? '' : 'none';
			zeroShaRow.style.display = ban ? '' : 'none';
		}

		/* ---------- scan results ---------- */

		var scanBody = E('tbody');
		var scanTable = E('table', { 'class': 'table' }, [
			E('thead', {}, E('tr', { 'class': 'tr' }, [
				E('th', { 'class': 'th' }, 'IP'),
				E('th', { 'class': 'th' }, 'MAC'),
				E('th', { 'class': 'th' }, _('操作'))
			])),
			scanBody
		]);

		var scanBtn = E('button', { 'class': 'cbi-button cbi-button-action' }, _('扫描网段'));

		function rebuildIpList(list) {
			while (ipList.firstChild)
				ipList.removeChild(ipList.firstChild);

			list.forEach(function(h) {
				ipList.appendChild(E('option', { 'value': h.ip }));
			});
		}

		function renderScan(list) {
			while (scanBody.firstChild)
				scanBody.removeChild(scanBody.firstChild);

			if (!list.length) {
				scanBody.appendChild(E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td', 'colspan': '3' }, _('暂无结果'))
				]));
				return;
			}

			list.forEach(function(h) {
				var fillBtn = E('button', { 'class': 'cbi-button cbi-button-neutral' }, _('填充'));

				fillBtn.addEventListener('click', function(ev) {
					ev.preventDefault();
					spa.value = h.ip;
					sha.value = h.mac;
					setLog(_('已填充源 IP / 源 MAC: ') + h.ip + ' / ' + h.mac);
				});

				scanBody.appendChild(E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td' }, h.ip),
					E('td', { 'class': 'td' }, h.mac),
					E('td', { 'class': 'td' }, fillBtn)
				]));
			});
		}

		function autofill() {
			var mac = self.hostMap[spa.value.trim()];

			if (mac)
				sha.value = mac;
		}

		/* ---------- actions ---------- */

		function loadInfo(name) {
			infoEl.textContent = _('读取中…');

			return fs.exec(CMD, [ 'info', name ]).then(function(res) {
				var it = parseJSON((res && res.stdout) || '', null);

				if (!it) {
					infoEl.textContent = _('读取接口信息失败');
					return;
				}

				self.current = it;
				renderInfo(it);

				tpa.value = it.gateway || '';
				tha.value = it.gateway_mac || '';

				if (!it.ip) {
					setLog(_('接口 ') + name + _(' 没有 IPv4 地址，无法扫描网段'));
				} else if (it.gateway && !it.gateway_mac) {
					setLog(_('未能获取网关 MAC，请手动填写目标 MAC'));
				}
			}).catch(function(e) {
				infoEl.textContent = _('读取接口信息失败') + ': ' + errText(e);
			});
		}

		function doScan() {
			var it = self.current;

			if (!it || !it.ip) {
				setLog(_('接口没有 IPv4 地址，无法扫描'));
				return;
			}

			scanBtn.disabled = true;
			setLog(_('正在扫描 ') + it.ip + '/' + it.prefix + ' ...');

			fs.exec(CMD, [ 'scan', it.name ]).then(function(res) {
				if (res.code !== 0) {
					setLog(_('扫描失败: ') +
					       ((res.stderr || '').trim() || ('code ' + res.code)));
					return;
				}

				var list = parseJSON(res.stdout || '', []);

				self.hostMap = Object.create(null);
				list.forEach(function(h) {
					self.hostMap[h.ip] = h.mac;
				});

				renderScan(list);
				rebuildIpList(list);
				setLog(_('扫描完成，发现 ') + list.length + _(' 台主机'));
			}).catch(function(e) {
				setLog(_('扫描失败: ') + errText(e));
			}).then(function() {
				scanBtn.disabled = false;
			});
		}

		/* ---------- streaming send logs / start & stop ---------- */

		var polling = false;
		var pollTimer = null;
		var running = false;

		function setRunning(v) {
			running = !!v;
			startBtn.disabled = running;
			stopBtn.disabled = !running;
		}

		function splitPoll(out) {
			var text = String(out || '');
			var idx = text.indexOf('\n');
			var state = (idx >= 0 ? text.slice(0, idx) : text).replace(/\r$/, '');

			return {
				running: state === 'running',
				log: idx >= 0 ? text.slice(idx + 1) : ''
			};
		}

		function pollOnce() {
			return fs.exec(CMD, [ 'poll' ]).then(function(res) {
				var p = splitPoll((res && res.stdout) || '');

				setRunning(p.running);
				setLog(p.log.replace(/\s+$/, '') || _('就绪'));
				return p.running;
			}).catch(function(e) {
				setRunning(false);
				setLog(_('读取日志失败: ') + errText(e));
				return false;
			});
		}

		function stopPolling() {
			polling = false;
			if (pollTimer) {
				clearTimeout(pollTimer);
				pollTimer = null;
			}
		}

		function pollLoop() {
			if (!polling)
				return;

			pollOnce().then(function(isRunning) {
				if (!polling)
					return;
				if (isRunning)
					pollTimer = setTimeout(pollLoop, 500);
				else
					stopPolling();
			});
		}

		function beginPolling() {
			if (polling)
				return;
			polling = true;
			pollLoop();
		}

		function doStart() {
			var ifn = ifaceSel.value;
			var sip = spa.value.trim(), smac = sha.value.trim();
			var dip = tpa.value.trim(), dmac = tha.value.trim();
			var mode = modeSel.value;

			if (!ifn)
				return setLog(_('请选择接口'));
			if (!ipOk(sip))
				return setLog(_('源 IP 格式不正确'));
			if (!macOk(smac))
				return setLog(_('源 MAC 格式不正确，可先扫描并从结果中填充'));
			if (!ipOk(dip))
				return setLog(_('目标 IP 格式不正确'));
			if (!macOk(dmac))
				return setLog(_('目标 MAC 格式不正确'));

			var count = String(countInp.value === '' ? '0' : countInp.value).trim();
			var duration = String(durationInp.value === '' ? '0' : durationInp.value).trim();

			if (!/^[0-9]+$/.test(count) || !/^[0-9]+$/.test(duration))
				return setLog(_('发送次数和持续时间必须是非负整数'));

			var args = [
				'start',
				'--iface', ifn,
				'--src-ip', sip,
				'--src-mac', smac,
				'--dst-ip', dip,
				'--dst-mac', dmac,
				'--mode', mode,
				'--interval', '1'
			];

			if (mode === 'ban') {
				args.push('--duration', duration);
				if (zeroSha.checked)
					args.push('--zero-sha');
			} else {
				args.push('--count', count);
			}

			startBtn.disabled = true;
			setLog(_('启动中…'));

			fs.exec(CMD, args).then(function(res) {
				var err = ((res && res.stderr) || '').trim();

				if (res && res.code !== 0) {
					setLog(_('启动失败: ') + (err || ('code ' + res.code)));
					setRunning(false);
					return;
				}

				setRunning(true);
				beginPolling();
			}).catch(function(e) {
				setRunning(false);
				setLog(_('启动失败: ') + errText(e));
			});
		}

		function doStop() {
			stopBtn.disabled = true;
			setLog(_('停止中…'));

			fs.exec(CMD, [ 'stop' ]).then(function(res) {
				var err = ((res && res.stderr) || '').trim();

				if (res && res.code !== 0 && err)
					setLog(_('停止失败: ') + err);
			}).catch(function(e) {
				setLog(_('停止失败: ') + errText(e));
			}).then(function() {
				stopPolling();
				return pollOnce();
			});
		}

		/* ---------- events ---------- */

		ifaceSel.addEventListener('change', function() {
			self.hostMap = Object.create(null);
			renderScan([]);
			rebuildIpList([]);
			loadInfo(ifaceSel.value);
		});

		refreshBtn.addEventListener('click', function(ev) {
			ev.preventDefault();
			loadInfo(ifaceSel.value);
		});

		spa.addEventListener('input', autofill);
		spa.addEventListener('change', autofill);
		spa.addEventListener('blur', autofill);

		modeSel.addEventListener('change', updateMode);
		useGwMacBtn.addEventListener('click', function(ev) {
			ev.preventDefault();
			var it = self.current;

			if (it && it.gateway_mac) {
				tha.value = it.gateway_mac;
				setLog(_('已使用网关 MAC: ') + it.gateway_mac);
			} else {
				setLog(_('未获取到网关 MAC'));
			}
		});
		useIfaceMacBtn.addEventListener('click', function(ev) {
			ev.preventDefault();
			var it = self.current;

			if (it && it.mac) {
				tha.value = it.mac;
				setLog(_('已使用接口 MAC: ') + it.mac);
			} else {
				setLog(_('未获取到接口 MAC'));
			}
		});
		scanBtn.addEventListener('click', function(ev) {
			ev.preventDefault();
			doScan();
		});
		startBtn.addEventListener('click', function(ev) {
			ev.preventDefault();
			doStart();
		});
		stopBtn.addEventListener('click', function(ev) {
			ev.preventDefault();
			doStop();
		});

		/* ---------- layout ---------- */

		var root = E('div', { 'class': 'cbi-map' }, [
			E('h2', {}, _('ARP 发送 / 扫描')),
			E('div', { 'class': 'cbi-map-descr' },
				_('在指定接口上发送伪造的 ARP 应答报文，或对接口所在 IPv4 网段进行 ARP 扫描。')),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('接口')),
				row(_('接口'), [ ifaceSel, ' ', refreshBtn ],
					_('默认 wanmac1，网关 / 网关 MAC 从所选接口读取')),
				row(_('接口信息'), infoEl)
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('发送 ARP 应答')),
				row(_('源 IP'), spa, _('被冒充的 IP，输入时按扫描结果自动补全，并自动填充源 MAC')),
				row(_('源 MAC'), sha, _('可从扫描结果自动填充，也可手动修改')),
				row(_('目标 IP'), tpa, _('默认填充接口读取到的网关地址')),
				row(_('目标 MAC'), [ tha, ' ', useGwMacBtn, ' ', useIfaceMacBtn ],
					_('默认填充接口读取到的网关 MAC，可点击右侧按钮选择使用网关 MAC 或接口 MAC')),
				row(_('模式'), modeSel,
					'ban: ' + _('先每秒发送目标 MAC 全为 0 的报文，结束后使用填写的目标 MAC 发送一帧')),
				countRow,
				durationRow,
				zeroShaRow,
				E('div', { 'class': 'cbi-value' }, [
					E('div', { 'class': 'cbi-value-field' }, [ startBtn, ' ', stopBtn ])
				])
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('扫描 IPv4 网段')),
				row(_('扫描'), [ scanBtn ],
					_('使用接口的 IP 与掩码计算网段并进行 ARP 扫描，结果可一键填充到上方')),
				scanTable
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('日志')),
				logEl
			]),

			ipList
		]);

		updateMode();
		renderScan([]);
		loadInfo(ifaceSel.value);
		pollOnce().then(function(isRunning) {
			if (isRunning)
				beginPolling();
		});

		return root;
	}
});
