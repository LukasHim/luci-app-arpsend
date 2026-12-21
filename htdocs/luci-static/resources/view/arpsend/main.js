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
		var list = this.ifaces || [];
		var patterns = [ 'wanmac1', 'wanmac0', 'wan' ];

		function matches(name, suffix) {
			return name === suffix || name.slice(-suffix.length) === suffix;
		}

		function pick(requireNetwork) {
			for (var p = 0; p < patterns.length; p++) {
				var suffix = patterns[p];

				/* Prefer an exact name, then the first wildcard match. */
				for (var i = 0; i < list.length; i++) {
					var it = list[i];
					var name = String(it.name || '');

					if (name === suffix &&
					    (!requireNetwork || (it.ip && it.gateway)))
						return name;
				}

				for (var j = 0; j < list.length; j++) {
					var cand = list[j];
					var cname = String(cand.name || '');

					if (matches(cname, suffix) &&
					    (!requireNetwork || (cand.ip && cand.gateway)))
						return cname;
				}
			}

			return null;
		}

		/* Prefer the matching wan interface that has both IPv4 and a gateway. */
		return pick(true) || pick(false) ||
		       (list.length ? list[0].name : 'wanmac1');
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
			'type': 'text', 'class': 'cbi-input-text',
			'placeholder': '192.168.1.1', 'autocomplete': 'off'
		});
		var sha = E('input', {
			'type': 'text', 'class': 'cbi-input-text',
			'placeholder': '00:11:22:33:44:55', 'autocomplete': 'off'
		});
		var tpa = E('input', {
			'type': 'text', 'class': 'cbi-input-text', 'list': 'arpsend-ip-list',
			'placeholder': '192.168.1.100', 'autocomplete': 'off'
		});
		var tha = E('input', {
			'type': 'text', 'class': 'cbi-input-text',
			'placeholder': '00:11:22:33:44:55', 'autocomplete': 'off'
		});

		var modeSel = E('select', { 'class': 'cbi-input-select' }, [
			E('option', { 'value': 'spoof' }, 'spoof — ' + _('按填写的源 / 目标发送 ARP 报文')),
			E('option', { 'value': 'ban' }, 'ban — ' + _('先发全零目标 MAC，结束后补发正式报文'))
		]);

		var useGwMacBtn = E('button', {
			'type': 'button', 'class': 'cbi-button cbi-button-neutral'
		}, _('使用网关 MAC'));
		var useIfaceMacBtn = E('button', {
			'type': 'button', 'class': 'cbi-button cbi-button-neutral'
		}, _('使用接口 MAC'));

		var durationInp = E('input', {
			'type': 'number', 'class': 'cbi-input-text',
			'value': '0', 'min': '0', 'step': '1'
		});
		var intervalInp = E('input', {
			'type': 'number', 'class': 'cbi-input-text',
			'value': '1', 'min': '1', 'step': '1'
		});
		var arpopInp = E('input', {
			'type': 'number', 'class': 'cbi-input-text',
			'value': '1', 'min': '1', 'max': '255', 'step': '1'
		});
		var restoreChk = E('input', { 'type': 'checkbox', 'checked': 'checked' });
		var zeroSha = E('input', { 'type': 'checkbox' });

		var durationRow = row(_('持续时间(秒)'), durationInp, _('发送持续时长，0 表示无限（直到点击停止）'));
		var intervalRow = row(_('发送间隔(秒)'), intervalInp, _('每帧之间的间隔秒数，最小 1'));
		var arpopRow = row(_('ARP 操作码 (--arpop)'), arpopInp,
			_('ARP 头中的操作码，1 = Request，2 = Reply，默认 1，spoof / ban 共用'));

		var zeroShaWrap = E('label', { 'class': 'cbi-checkbox' }, [
			zeroSha,
			' ',
			_('同时将 ARP 源 MAC 置为 00:00:00:00:00:00')
		]);

		var extraRow = row(_('附加'), E('div', {}, [
			E('label', { 'class': 'cbi-checkbox' }, [
				restoreChk,
				' ',
				_('结束时还原（补发源 IP 真实 MAC 的报文）')
			]),
			zeroShaWrap
		]), _('结束时还原会先解析源 IP 的真实 MAC，并在任务结束或点击停止后补发一帧正式报文'));

		var startBtn = E('button', { 'type': 'button', 'class': 'cbi-button cbi-button-negative' }, _('启动'));
		var stopBtn = E('button', { 'type': 'button', 'class': 'cbi-button cbi-button-neutral', 'disabled': 'disabled' }, _('停止'));

		function updateMode() {
			zeroShaWrap.style.display = (modeSel.value === 'ban') ? '' : 'none';
		}

		/* ---------- scan results ---------- */

		var scanBody = E('tbody');
		var scanTable = E('table', { 'class': 'table' }, [
			E('thead', {}, E('tr', { 'class': 'tr' }, [
				E('th', { 'class': 'th' }, 'IP'),
				E('th', { 'class': 'th' }, 'MAC'),
				E('th', { 'class': 'th' }, _('厂商')),
				E('th', { 'class': 'th' }, _('系统指纹')),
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

		function fingerprintOne(ifname, h, cell) {
			cell.textContent = _('查询中…');

			return fs.exec(CMD, [ 'fingerprint', ifname, h.ip, h.mac || '' ]).then(function(res) {
				var fp = parseJSON((res && res.stdout) || '', null);

				if (!res || res.code !== 0 || !fp) {
					cell.textContent = _('查询失败');
					cell.title = ((res && res.stderr) || '').trim();
					return;
				}

				cell.textContent = (fp.system === 'No Response') ?
					_('无响应') : (fp.system || _('未知'));
				cell.title = fp.fingerprint ?
					('fingerprint: ' + fp.fingerprint) : '';
			}).catch(function(e) {
				cell.textContent = _('查询失败');
				cell.title = errText(e);
			});
		}

		function fingerprintList(ifname, list) {
			var gen = self.fpGeneration;
			var i = 0;

			function next() {
				if (gen !== self.fpGeneration || i >= list.length)
					return;

				var h = list[i++];
				var cell = self.fpCells[h.ip];

				if (!cell)
					return next();

				fingerprintOne(ifname, h, cell).then(next);
			}

			next();
		}

		function renderScan(list) {
			self.fpGeneration = (self.fpGeneration || 0) + 1;
			self.fpCells = Object.create(null);

			while (scanBody.firstChild)
				scanBody.removeChild(scanBody.firstChild);

			if (!list.length) {
				scanBody.appendChild(E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td', 'colspan': '5' }, _('暂无结果'))
				]));
				return;
			}

			list.forEach(function(h) {
				var fillBtn = E('button', { 'class': 'cbi-button cbi-button-neutral' }, _('填充'));
				var fpBtn = E('button', { 'class': 'cbi-button cbi-button-neutral' }, _('指纹'));
				var fpCell = E('td', {
					'class': 'td',
					'style': 'max-width:26em;word-break:break-word;'
				}, _('待查询'));

				self.fpCells[h.ip] = fpCell;

				fillBtn.addEventListener('click', function(ev) {
					ev.preventDefault();
					tpa.value = h.ip;
					tha.value = h.mac;
					setLog(_('已填充目标 IP / 目标 MAC: ') + h.ip + ' / ' + h.mac);
				});

				fpBtn.addEventListener('click', function(ev) {
					ev.preventDefault();
					fingerprintOne(self.current ? self.current.name : '', h, fpCell);
				});

				scanBody.appendChild(E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td' }, h.ip),
					E('td', { 'class': 'td' }, h.mac),
					E('td', {
						'class': 'td',
						'style': 'max-width:20em;word-break:break-word;'
					}, h.vendor || '-'),
					fpCell,
					E('td', { 'class': 'td' }, [ fillBtn, ' ', fpBtn ])
				]));
			});
		}

		function autofill() {
			var mac = self.hostMap[tpa.value.trim()];

			if (mac)
				tha.value = mac;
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

				spa.value = it.gateway || '';
				sha.value = it.gateway_mac || '';

				if (!it.ip) {
					setLog(_('接口 ') + name + _(' 没有 IPv4 地址，无法扫描网段'));
				} else if (it.gateway && !it.gateway_mac) {
					setLog(_('未能获取网关 MAC，请手动填写源 MAC'));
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
				fingerprintList(it.name, list);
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

			var duration = String(durationInp.value === '' ? '0' : durationInp.value).trim();
			var interval = String(intervalInp.value === '' ? '1' : intervalInp.value).trim();
			var arpop = String(arpopInp.value === '' ? '1' : arpopInp.value).trim();

			if (!/^[0-9]+$/.test(duration) || !/^[0-9]+$/.test(interval) || !/^[0-9]+$/.test(arpop))
				return setLog(_('持续时间、发送间隔和 ARP 操作码必须是非负整数'));

			if (+interval < 1)
				return setLog(_('发送间隔至少为 1 秒'));

			if (+arpop < 1 || +arpop > 255)
				return setLog(_('ARP 操作码必须在 1 - 255 之间'));

			var args = [
				'start',
				'--iface', ifn,
				'--src-ip', sip,
				'--src-mac', smac,
				'--dst-ip', dip,
				'--dst-mac', dmac,
				'--mode', mode,
				'--duration', duration,
				'--interval', interval,
				'--arpop', arpop,
				'--restore', restoreChk.checked ? '1' : '0'
			];

			if (mode === 'ban' && zeroSha.checked)
				args.push('--zero-sha');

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
			tpa.value = '';
			tha.value = '';
			renderScan([]);
			rebuildIpList([]);
			loadInfo(ifaceSel.value);
		});

		refreshBtn.addEventListener('click', function(ev) {
			ev.preventDefault();
			loadInfo(ifaceSel.value);
		});

		tpa.addEventListener('input', autofill);
		tpa.addEventListener('change', autofill);
		tpa.addEventListener('blur', autofill);

		modeSel.addEventListener('change', updateMode);
		useGwMacBtn.addEventListener('click', function(ev) {
			ev.preventDefault();
			var it = self.current;

			if (it && it.gateway_mac) {
				sha.value = it.gateway_mac;
				setLog(_('已使用网关 MAC: ') + it.gateway_mac);
			} else {
				setLog(_('未获取到网关 MAC'));
			}
		});
		useIfaceMacBtn.addEventListener('click', function(ev) {
			ev.preventDefault();
			var it = self.current;

			if (it && it.mac) {
				sha.value = it.mac;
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
				_('在指定接口上发送自定义 ARP 报文，或对接口所在 IPv4 网段进行 ARP 扫描。')),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('接口')),
				row(_('接口'), [ ifaceSel, ' ', refreshBtn ],
					_('默认依次匹配 *wanmac1、*wanmac0、*wan，并优先选择有 IPv4 与网关的接口')),
				row(_('接口信息'), infoEl)
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('发送 ARP 报文')),
				row(_('源 IP'), spa, _('默认填充接口读取到的网关地址')),
				row(_('源 MAC'), [ sha, ' ', useGwMacBtn, ' ', useIfaceMacBtn ],
					_('默认填充接口读取到的网关 MAC，可点击右侧按钮选择使用网关 MAC 或接口 MAC')),
				row(_('目标 IP'), tpa, _('从扫描结果中选择或手动输入，输入时按扫描结果自动填充目标 MAC')),
				row(_('目标 MAC'), tha, _('可从扫描结果自动填充，也可手动修改')),
				row(_('模式'), modeSel,
					'ban: ' + _('先按发送间隔发送目标 MAC 全为 0 的报文，结束后使用填写的目标 MAC 补发一帧')),
				durationRow,
				intervalRow,
				arpopRow,
				extraRow,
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
