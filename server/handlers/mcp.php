<?php
// Servidores MCP (Model Context Protocol): mcp_get, mcp_save, mcp_tools y mcp_call.
// La configuración usa el mismo formato que Claude Desktop: {"mcpServers": {"nombre": {"command", "args", "env"} | {"url", "headers"}}}.
// Ejecuta programas del PC, así que: solo desde este mismo PC, solo con la cabecera X-IA-Local (impide que otra página web lo pida
// a escondidas) y los servidores salen únicamente de lo guardado aquí, nunca de lo que mande la petición de una llamada.
// shortcut: cada llamada arranca el servidor, hace el intercambio y lo cierra (sin proceso persistente); si algún servidor tarda
// mucho en arrancar, mantener procesos vivos desde la app de escritorio.
if (!defined('IA_LOCAL')) { http_response_code(403); exit; }
header('Content-Type: application/json');

function mcp_fail($code, $msg) { http_response_code($code); echo json_encode(['error' => $msg], JSON_UNESCAPED_UNICODE); exit; }
$host = strtolower(preg_replace('/:\d+$/', '', $_SERVER['HTTP_HOST'] ?? ''));
if (!in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true) || !in_array($host, ['127.0.0.1', 'localhost', '[::1]'], true)) mcp_fail(403, 'MCP solo se puede usar desde este PC (abre la app como http://localhost o 127.0.0.1)');
if (($_SERVER['HTTP_X_IA_LOCAL'] ?? '') !== '1') mcp_fail(403, 'Falta la cabecera X-IA-Local');

$MCP_FILE = $DATA_DIR . '/mcp.json';
function mcp_servers() {
    global $MCP_FILE;
    $j = is_file($MCP_FILE) ? json_decode((string)file_get_contents($MCP_FILE), true) : null;
    $s = is_array($j) && is_array($j['mcpServers'] ?? null) ? $j['mcpServers'] : [];
    return array_filter($s, fn($c) => is_array($c) && empty($c['disabled']));
}

function mcp_cmdline($cmd, $args) { // una sola cadena: en Windows así se resuelven npx.cmd, uvx.exe…
    $q = fn($a) => preg_match('/^[A-Za-z0-9_.:\/\\\\=@+-]+$/', $a) ? $a : (stripos(PHP_OS, 'WIN') === 0 ? '"' . str_replace('"', '\\"', $a) . '"' : escapeshellarg($a));
    return implode(' ', array_map($q, array_merge([(string)$cmd], array_map('strval', $args))));
}

// stdio: arranca el programa, hace initialize + la petición y lo cierra
function mcp_exchange_stdio($cfg, $method, $params, $timeout) {
    $nul = stripos(PHP_OS, 'WIN') === 0 ? 'NUL' : '/dev/null';
    $env = getenv(); foreach (($cfg['env'] ?? []) as $k => $v) $env[(string)$k] = (string)$v;
    $p = @proc_open(mcp_cmdline($cfg['command'], $cfg['args'] ?? []), [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['file', $nul, 'w']], $pipes, !empty($cfg['cwd']) ? $cfg['cwd'] : null, $env);
    if (!is_resource($p)) throw new Exception('No se pudo ejecutar «' . $cfg['command'] . '»');
    $pid = proc_get_status($p)['pid'];
    stream_set_blocking($pipes[1], false);
    $buf = ''; $deadline = microtime(true) + $timeout;
    $send = function ($m) use ($pipes) { fwrite($pipes[0], json_encode($m, JSON_UNESCAPED_UNICODE) . "\n"); fflush($pipes[0]); };
    $wait = function ($id) use (&$buf, $pipes, $deadline, $p) {
        while (true) {
            while (($nl = strpos($buf, "\n")) !== false) {
                $line = trim(substr($buf, 0, $nl)); $buf = substr($buf, $nl + 1);
                $m = json_decode($line, true);
                if (is_array($m) && ($m['id'] ?? null) === $id && !isset($m['method'])) {
                    if (isset($m['error'])) throw new Exception($m['error']['message'] ?? 'Error del servidor MCP');
                    return $m['result'] ?? [];
                }
            }
            if (microtime(true) > $deadline) throw new Exception('El servidor MCP no respondió a tiempo');
            if (!proc_get_status($p)['running'] && feof($pipes[1])) throw new Exception('El servidor MCP se cerró (¿está instalado el comando?)');
            $r = [$pipes[1]]; $w = $e = null;
            if (@stream_select($r, $w, $e, 0, 200000)) $buf .= (string)fread($pipes[1], 65536);
        }
    };
    try {
        $send(['jsonrpc' => '2.0', 'id' => 1, 'method' => 'initialize', 'params' => ['protocolVersion' => '2025-03-26', 'capabilities' => (object)[], 'clientInfo' => ['name' => 'local-ai-ui', 'version' => '2.0']]]);
        $wait(1);
        $send(['jsonrpc' => '2.0', 'method' => 'notifications/initialized']);
        $send(['jsonrpc' => '2.0', 'id' => 2, 'method' => $method, 'params' => (object)$params]);
        return $wait(2);
    } finally {
        @fclose($pipes[0]); @fclose($pipes[1]);
        if (stripos(PHP_OS, 'WIN') === 0) @exec('taskkill /T /F /PID ' . (int)$pid . ' 2>NUL'); else @proc_terminate($p, 9);
        @proc_close($p);
    }
}

// HTTP (streamable HTTP): la respuesta es JSON o SSE
function mcp_post($url, $headers, $body, &$sid, $timeout) {
    $hdrs = ['Content-Type: application/json', 'Accept: application/json, text/event-stream'];
    foreach ($headers as $k => $v) $hdrs[] = "$k: $v";
    if ($sid) $hdrs[] = "Mcp-Session-Id: $sid";
    $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_HTTPHEADER => $hdrs, CURLOPT_POSTFIELDS => json_encode($body), CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => $timeout,
        CURLOPT_HEADERFUNCTION => function ($c, $h) use (&$sid) { if (stripos($h, 'mcp-session-id:') === 0) $sid = trim(substr($h, 15)); return strlen($h); }]);
    $r = curl_exec($ch);
    if ($r === false) throw new Exception('No se pudo conectar: ' . curl_error($ch));
    if (!isset($body['id'])) return null;
    $msgs = [];
    foreach (preg_split('/\r?\n/', (string)$r) as $l) { if (strpos($l, 'data:') === 0) $msgs[] = json_decode(trim(substr($l, 5)), true); }
    if (!$msgs) $msgs[] = json_decode((string)$r, true);
    foreach ($msgs as $m) {
        if (is_array($m) && ($m['id'] ?? null) === $body['id']) {
            if (isset($m['error'])) throw new Exception($m['error']['message'] ?? 'Error del servidor MCP');
            return $m['result'] ?? [];
        }
    }
    throw new Exception('Respuesta MCP inesperada');
}
function mcp_exchange_http($cfg, $method, $params, $timeout) {
    $sid = null; $h = is_array($cfg['headers'] ?? null) ? $cfg['headers'] : [];
    mcp_post($cfg['url'], $h, ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'initialize', 'params' => ['protocolVersion' => '2025-03-26', 'capabilities' => (object)[], 'clientInfo' => ['name' => 'local-ai-ui', 'version' => '2.0']]], $sid, $timeout);
    mcp_post($cfg['url'], $h, ['jsonrpc' => '2.0', 'method' => 'notifications/initialized'], $sid, $timeout);
    return mcp_post($cfg['url'], $h, ['jsonrpc' => '2.0', 'id' => 2, 'method' => $method, 'params' => (object)$params], $sid, $timeout);
}
function mcp_exchange($cfg, $method, $params = [], $timeout = 60) {
    if (!empty($cfg['url'])) return mcp_exchange_http($cfg, $method, $params, $timeout);
    if (!empty($cfg['command'])) return mcp_exchange_stdio($cfg, $method, $params, $timeout);
    throw new Exception('El servidor necesita «command» o «url»');
}

$in = json_decode(file_get_contents('php://input'), true) ?: [];
switch ($action) {
    case 'mcp_get':
        echo json_encode(['config' => is_file($MCP_FILE) ? file_get_contents($MCP_FILE) : "{\n  \"mcpServers\": {}\n}"]);
        break;
    case 'mcp_save':
        $j = json_decode((string)($in['config'] ?? ''), true);
        if (!is_array($j) || !is_array($j['mcpServers'] ?? null)) mcp_fail(400, 'JSON no válido: debe tener la forma {"mcpServers": {...}}');
        foreach ($j['mcpServers'] as $n => $c) if (!is_array($c) || (empty($c['command']) && empty($c['url']))) mcp_fail(400, "El servidor «$n» necesita «command» o «url»");
        if (!is_dir($DATA_DIR)) @mkdir($DATA_DIR, 0775, true);
        file_put_contents($MCP_FILE, json_encode($j, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
        echo json_encode(['ok' => true, 'servers' => count($j['mcpServers'])]);
        break;
    case 'mcp_tools':
        $tools = []; $errors = [];
        foreach (mcp_servers() as $name => $cfg) {
            try {
                $r = mcp_exchange($cfg, 'tools/list');
                foreach ($r['tools'] ?? [] as $t) $tools[] = ['server' => (string)$name, 'name' => $t['name'], 'description' => $t['description'] ?? '', 'inputSchema' => $t['inputSchema'] ?? ['type' => 'object', 'properties' => (object)[]]];
            } catch (Exception $e) { $errors[] = "$name: " . $e->getMessage(); }
        }
        echo json_encode(['tools' => $tools, 'errors' => $errors], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
        break;
    case 'mcp_call':
        $s = mcp_servers(); $name = (string)($in['server'] ?? '');
        if (!isset($s[$name])) mcp_fail(400, 'Servidor MCP desconocido: ' . $name);
        try { $r = mcp_exchange($s[$name], 'tools/call', ['name' => (string)($in['tool'] ?? ''), 'arguments' => (object)($in['arguments'] ?? [])], 120); }
        catch (Exception $e) { mcp_fail(502, $e->getMessage()); }
        $text = [];
        foreach ($r['content'] ?? [] as $c) $text[] = ($c['type'] ?? '') === 'text' ? $c['text'] : '[' . ($c['type'] ?? 'contenido') . ' no mostrable]';
        echo json_encode(['result' => implode("\n", $text), 'isError' => !empty($r['isError'])], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
        break;
    default: mcp_fail(404, 'Acción desconocida');
}
