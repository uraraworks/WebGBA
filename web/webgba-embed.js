/*!
 * WebGBA 埋め込みローダ v0.3（MIT）
 * 使い方:
 *   <script src="https://YOUR-HOST/webgba-embed.js"></script>
 *   <div data-webgba-rom="roms/game.gba" data-webgba-scale="2"></div>     ← 自動で埋め込み
 *   または const p = WebGBA.embed('#el', { rom: 'roms/game.gba', scale: 2, autoplay: false });
 *          await p.call('pause'); const s = await p.call('getStatus'); p.on('romloaded', fn);
 * 実体は embed.html を iframe で読み込む（ページごとにコアを分離するため）。
 */
(function () {
  'use strict';
  var script = document.currentScript;
  var BASE = script ? new URL('.', script.src).href : new URL('.', location.href).href;
  var seq = 0;

  function Player(iframe) {
    this.iframe = iframe;
    this.pending = {};
    this.handlers = {};
    var self = this;
    this._onMessage = function (e) {
      if (e.source !== iframe.contentWindow || !e.data || typeof e.data.webgba !== 'string') return;
      var m = e.data;
      if (m.webgba === 'reply' && self.pending[m.id]) {
        var p = self.pending[m.id];
        delete self.pending[m.id];
        if (m.ok) p.resolve(m.result);
        else p.reject(new Error(m.error));
      } else if (m.webgba === 'event') {
        (self.handlers[m.type] || []).forEach(function (fn) { fn(m.detail); });
        (self.handlers['*'] || []).forEach(function (fn) { fn(m.type, m.detail); });
      }
    };
    window.addEventListener('message', this._onMessage);
  }
  Player.prototype.call = function (cmd) {
    var args = Array.prototype.slice.call(arguments, 1);
    var id = ++seq;
    var self = this;
    var target = new URL(this.iframe.src).origin;
    return new Promise(function (resolve, reject) {
      self.pending[id] = { resolve: resolve, reject: reject };
      self.iframe.contentWindow.postMessage({ webgba: 'cmd', id: id, cmd: cmd, args: args }, target);
    });
  };
  Player.prototype.on = function (type, fn) {
    (this.handlers[type] = this.handlers[type] || []).push(fn);
    return this;
  };
  Player.prototype.destroy = function () {
    window.removeEventListener('message', this._onMessage);
    this.iframe.remove();
  };

  function embed(target, opts) {
    opts = opts || {};
    var el = typeof target === 'string' ? document.querySelector(target) : target;
    if (!el) throw new Error('WebGBA.embed: 要素が見つかりません: ' + target);
    if (!opts.rom) throw new Error('WebGBA.embed: rom を指定してください');
    var scale = Number(opts.scale || 2);
    var controls = opts.controls !== false;
    var q = new URLSearchParams();
    q.set('rom', new URL(opts.rom, location.href).href); // ホストページ基準で絶対URL化
    if (opts.autoplay) q.set('autoplay', '1');
    if (!controls) q.set('controls', '0');
    if (opts.touch !== undefined) q.set('touch', String(opts.touch)); // 旧名（v0.1）
    if (opts.vpad !== undefined) q.set('vpad', String(opts.vpad)); // 'auto' | 'on' | 'off'
    if (opts.vpadSide) q.set('vpadSide', String(opts.vpadSide)); // 'left' | 'right'
    if (opts.vpadPlace) q.set('vpadPlace', String(opts.vpadPlace)); // 'overlay' | 'below'
    if (opts.vpadSize) q.set('vpadSize', String(opts.vpadSize)); // 60-160 (%)
    if (opts.vpadOpacity) q.set('vpadOpacity', String(opts.vpadOpacity)); // 15-100 (%)
    if (opts.debug) q.set('debug', '1');
    if (opts.volume !== undefined) q.set('volume', String(opts.volume));
    if (opts.muted) q.set('muted', '1');
    var iframe = document.createElement('iframe');
    iframe.src = (opts.base || BASE) + 'embed.html?' + q.toString();
    iframe.width = String(240 * scale);
    iframe.height = String(160 * scale + (controls ? 30 : 0));
    iframe.style.border = '0';
    iframe.style.maxWidth = '100%';
    iframe.title = opts.title || 'WebGBA';
    iframe.allow = 'autoplay; fullscreen; gamepad';
    el.appendChild(iframe);
    return new Player(iframe);
  }

  function autoMount() {
    var nodes = document.querySelectorAll('[data-webgba-rom]:not([data-webgba-mounted])');
    Array.prototype.forEach.call(nodes, function (n) {
      n.setAttribute('data-webgba-mounted', '1');
      n.webgba = embed(n, {
        rom: n.getAttribute('data-webgba-rom'),
        scale: n.getAttribute('data-webgba-scale') || 2,
        autoplay: n.getAttribute('data-webgba-autoplay') === '1',
        controls: n.getAttribute('data-webgba-controls') !== '0',
        vpad: n.getAttribute('data-webgba-vpad') || undefined,
        vpadSide: n.getAttribute('data-webgba-vpad-side'),
        vpadPlace: n.getAttribute('data-webgba-vpad-place'),
        vpadSize: n.getAttribute('data-webgba-vpad-size'),
        vpadOpacity: n.getAttribute('data-webgba-vpad-opacity'),
      });
    });
  }

  window.WebGBA = { embed: embed, mount: autoMount, base: BASE, version: '0.3.0' };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoMount);
  else autoMount();
})();
