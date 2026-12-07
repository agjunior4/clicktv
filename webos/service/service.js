// Serviço do Click TV na TV LG: faz os pedidos à API do servidor IPTV com a mesma
// identificação do app Android (sem os cabeçalhos de navegador que alguns painéis recusam).
/* eslint-disable no-var, prefer-arrow-callback, func-names */
var Service = require('webos-service');
var http = require('http');
var https = require('https');
var zlib = require('zlib');
var urlLib = require('url');

var SERVICE_ID = 'br.com.clicktv.service';
var USER_AGENT = 'ClickTV/1.1 (Linux; Android TV)';
var MAX_BYTES = 48 * 1024 * 1024;
var service = new Service(SERVICE_ID);

function get(url, redirects, done) {
  var u;
  try { u = urlLib.parse(url); } catch (e) { done({ netError: true, message: 'endereço inválido' }); return; }
  var lib = u.protocol === 'https:' ? https : http;
  var finished = false;
  function finish(r) { if (!finished) { finished = true; done(r); } }
  var req = lib.get({
    protocol: u.protocol,
    hostname: u.hostname,
    port: u.port,
    path: u.path,
    headers: { 'User-Agent': USER_AGENT, 'Accept-Encoding': 'gzip', Connection: 'Keep-Alive' },
  }, function (res) {
    var code = res.statusCode;
    if ([301, 302, 303, 307, 308].indexOf(code) >= 0 && res.headers.location && redirects > 0) {
      res.resume();
      get(urlLib.resolve(url, res.headers.location), redirects - 1, finish);
      return;
    }
    var stream = /gzip/i.test(res.headers['content-encoding'] || '') ? res.pipe(zlib.createGunzip()) : res;
    var chunks = [];
    var size = 0;
    stream.on('data', function (c) {
      size += c.length;
      if (size > MAX_BYTES) { req.abort(); finish({ tooLarge: true }); return; }
      chunks.push(c);
    });
    stream.on('end', function () { finish({ status: code, text: Buffer.concat(chunks).toString('utf8') }); });
    stream.on('error', function (e) { finish({ netError: true, message: String(e && e.message) }); });
  });
  req.setTimeout(30000, function () { req.abort(); finish({ timeout: true }); });
  req.on('error', function (e) { finish({ netError: true, message: String(e && e.message) }); });
}

service.register('get', function (message) {
  var url = message.payload && message.payload.url;
  if (!url || !/^https?:\/\//i.test(url)) {
    message.respond({ returnValue: false, errorText: 'url inválida' });
    return;
  }
  // Mantém o serviço vivo enquanto o pedido está em andamento (se a TV permitir).
  var activity = null;
  var done = false;
  try {
    service.activityManager.create('clicktv-get', function (a) {
      activity = a;
      if (done) try { service.activityManager.complete(a, function () {}); } catch (e) { /* ok */ }
    });
  } catch (e) { /* segue sem */ }
  get(url, 5, function (r) {
    done = true;
    r.returnValue = !r.tooLarge;
    message.respond(r);
    if (activity) try { service.activityManager.complete(activity, function () {}); } catch (e) { /* ok */ }
  });
});
