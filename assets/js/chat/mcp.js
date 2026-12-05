// Servidores MCP: configuración en Configuraciones y herramientas que se le ofrecen al modelo junto con las de la carpeta
// (script clásico: comparte ámbito global con el resto de assets/js/chat/; el orden de carga está en index.html)

const MCP_HDR = { ...JSON_HDR, 'X-IA-Local': '1' }; // la cabecera obliga al navegador a pedir permiso antes: otra web no puede lanzar programas
let mcpTools = []; // [{server, name, description, inputSchema}] cargadas la última vez
try { mcpTools = JSON.parse(localStorage.getItem('mcpTools') || '[]'); } catch (_) {}
const mcpName = x => `mcp__${x.server}__${x.name}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);
// Herramientas en formato Ollama/OpenAI, solo si el usuario las tiene activadas
const mcpActiveTools = () => localStorage.getItem('mcpOn') === '0' ? [] : mcpTools.map(x => ({ type: 'function', function: { name: mcpName(x), description: `[${x.server}] ${x.description}`.slice(0, 1000), parameters: x.inputSchema } }));

// Busca en un texto una llamada a herramienta escrita como JSON ({"name": ..., "arguments": {...}}), con o sin ```json o <tool_call>
function textToolCall(text, names) {
  for (let i = text.indexOf('{'); i >= 0; i = text.indexOf('{', i + 1)) {
    let depth = 0, inStr = false, esc = false, end = -1;
    for (let k = i; k < text.length; k++) {
      const ch = text[k];
      if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; }
      else if (ch === '"') inStr = true;
      else if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) { end = k; break; }
    }
    if (end < 0) continue;
    try {
      const o = JSON.parse(text.slice(i, end + 1));
      const name = o.name || o.tool || o.function?.name;
      if (!names.includes(name)) continue;
      const rest = (text.slice(0, i) + text.slice(end + 1)).replace(/```(?:json)?\s*```/g, '').replace(/<\/?tool_call>/g, '').trim();
      return { call: { function: { name, arguments: o.arguments || o.parameters || o.args || o.function?.arguments || {} } }, rest };
    } catch (_) { /* no era JSON de llamada */ }
  }
  return null;
}

async function runMcpTool(call, signal) {
  const name = call.function?.name || '';
  let args = call.function?.arguments || {};
  if (typeof args === 'string') { try { args = JSON.parse(args); } catch (_) { args = {}; } }
  const x = mcpTools.find(t => mcpName(t) === name);
  if (!x) return { result: `Herramienta desconocida: ${name}`, summary: name, error: true, mcp: true };
  const props = x.inputSchema?.properties; // el modelo a veces inventa parámetros: solo se pasan los que la herramienta declara
  if (props && typeof props === 'object') args = Object.fromEntries(Object.entries(args).filter(([k]) => k in props));
  try {
    const j = await dbApi('mcp_call', { method: 'POST', headers: MCP_HDR, signal, body: JSON.stringify({ server: x.server, tool: x.name, arguments: args }) });
    return { result: j.result || '(sin contenido)', summary: `${x.server} › ${x.name}`, error: !!j.isError, mcp: true };
  } catch (e) {
    if (signal.aborted) throw e;
    return { result: 'Error: ' + e.message, summary: `${x.server} › ${x.name}: ${e.message}`, error: true, mcp: true };
  }
}

// ---- Configuraciones ----
const mcpInfo = (txt, cls) => { $('mcpInfo').textContent = txt; $('mcpInfo').className = cls || 'muted'; };
$('mcpOn').checked = localStorage.getItem('mcpOn') !== '0';
$('pyOn').checked = pyOn();
$('pyOn').onchange = () => localStorage.setItem('pyOn', $('pyOn').checked ? '1' : '0');
$('mcpOn').onchange = () => localStorage.setItem('mcpOn', $('mcpOn').checked ? '1' : '0');
$('settingsBtn').addEventListener('click', async () => {
  try { $('mcpCfg').value = (await dbApi('mcp_get', { headers: { 'X-IA-Local': '1' } })).config; }
  catch (e) { mcpInfo(e.message, 'bad'); }
  if (!$('mcpInfo').textContent) mcpInfo(mcpTools.length ? `${mcpTools.length} herramienta(s) cargadas` : '');
});
$('mcpSave').onclick = async () => {
  const btn = $('mcpSave'); btn.disabled = true; mcpInfo('Guardando y arrancando los servidores… (la primera vez puede tardar)');
  try {
    await dbApi('mcp_save', { method: 'POST', headers: MCP_HDR, body: JSON.stringify({ config: $('mcpCfg').value }) });
    const j = await dbApi('mcp_tools', { method: 'POST', headers: MCP_HDR, body: '{}' });
    mcpTools = j.tools; localStorage.setItem('mcpTools', JSON.stringify(mcpTools));
    const by = {}; mcpTools.forEach(x => by[x.server] = (by[x.server] || 0) + 1);
    mcpInfo((mcpTools.length ? '✔ ' + Object.entries(by).map(([k, n]) => `${k}: ${n} herramienta(s)`).join(' · ') : 'No hay servidores configurados o no exponen herramientas') +
      (j.errors.length ? '\n⚠ ' + j.errors.join('\n⚠ ') : ''), j.errors.length ? 'bad' : 'ok');
  } catch (e) { mcpInfo('✘ ' + e.message, 'bad'); }
  btn.disabled = false;
};
