// Comandos con «/»: menú al escribir y ejecución real contra Ollama (/set, /save, /show, /load, /list, /clear, /bye, /help)
// (script clásico: comparte ámbito global con el resto de assets/js/chat/; el orden de carga está en index.html)

// Parámetros de /set parameter. «ui» = campo del diálogo de configuración; el resto se guarda en el chat (c.opts.extra) y viaja en cada petición
const PARAMS = {
  num_ctx: 'tokens de contexto (p. ej. 32768)', temperature: 'creatividad, 0 a 2', top_p: 'muestreo por probabilidad acumulada, 0 a 1',
  top_k: 'muestreo entre los K más probables', repeat_penalty: 'penalización de repetición (p. ej. 1.1)', num_predict: 'máximo de tokens a generar (-1 = sin límite)', seed: 'semilla para respuestas repetibles',
};
const COMMANDS = [
  { cmd: '/set parameter', args: '<nombre> <valor>', desc: 'Cambia un parámetro del chat (num_ctx, temperature, top_p…)' },
  { cmd: '/set system', args: '<texto>', desc: 'Cambia el prompt de sistema de este chat' },
  { cmd: '/show info', args: '', desc: 'Muestra información del modelo actual' },
  { cmd: '/save', args: '<nombre>', desc: 'Guarda el modelo actual con los parámetros del chat como un modelo nuevo' },
  { cmd: '/load', args: '<modelo>', desc: 'Cambia al modelo indicado' },
  { cmd: '/list', args: '', desc: 'Lista los modelos instalados' },
  { cmd: '/clear', args: '', desc: 'Empieza un chat nuevo' },
  { cmd: '/bye', args: '', desc: 'Cierra este chat y abre uno nuevo' },
  { cmd: '/help', args: '', desc: 'Muestra los comandos disponibles' },
];

// Mensaje local (no se guarda ni se envía a la IA); desaparece al cambiar de chat o repintar
function cmdNote(text, bad) {
  const d = document.createElement('div');
  d.className = 'cmd-note' + (bad ? ' bad' : '');
  d.textContent = text;
  const box = $('messages');
  box.querySelector('.empty')?.remove();
  box.appendChild(d); box.scrollTop = box.scrollHeight;
}

// Qué muestra el menú para lo escrito hasta ahora: [{ fill, label, desc }]
function menuItems(v) {
  if (!v.startsWith('/')) return [];
  const m = v.match(/^\/set parameter (\S*)$/i);
  if (m) return Object.entries(PARAMS).filter(([k]) => k.startsWith(m[1].toLowerCase())).map(([k, d]) => ({ fill: `/set parameter ${k} `, label: k, desc: d }));
  const lm = v.match(/^\/load (\S*)$/i);
  if (lm) return [...$('model').options].filter(o => o.value.toLowerCase().includes(lm[1].toLowerCase())).map(o => ({ fill: `/load ${o.value}`, label: o.value, desc: '' }));
  if (/\s/.test(v.replace(/^\/set (?=\S*$)/i, '').replace(/^\/show (?=\S*$)/i, ''))) return []; // ya está escribiendo argumentos
  const q = v.toLowerCase();
  return COMMANDS.filter(c => c.cmd.startsWith(q)).concat(COMMANDS.filter(c => !c.cmd.startsWith(q) && c.cmd.includes(q.slice(1))))
    .map(c => ({ fill: c.cmd + (c.args ? ' ' : ''), label: c.cmd + (c.args ? ' ' + c.args : ''), desc: c.desc, run: !c.args }));
}

let menuSel = 0, menuList = [];
function drawMenu() {
  const el = $('cmdMenu');
  menuList = menuItems($('input').value);
  el.hidden = !menuList.length;
  if (menuSel >= menuList.length) menuSel = 0;
  el.innerHTML = '';
  menuList.forEach((it, i) => {
    const d = document.createElement('div');
    d.className = 'cmd-item' + (i === menuSel ? ' sel' : '');
    d.innerHTML = '<b></b><span></span>';
    d.firstChild.textContent = it.label; d.lastChild.textContent = t(it.desc);
    d.onmousedown = e => { e.preventDefault(); pickMenu(i); };
    el.appendChild(d);
  });
}
function pickMenu(i) {
  const it = menuList[i]; if (!it) return;
  $('input').value = it.fill; $('input').focus();
  menuSel = 0; drawMenu();
}
$('input').addEventListener('input', () => { menuSel = 0; drawMenu(); });
$('input').addEventListener('blur', () => { $('cmdMenu').hidden = true; });
// En fase de captura para ir antes del Enter que envía
$('input').addEventListener('keydown', e => {
  if ($('cmdMenu').hidden) return;
  const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
  if (e.key === 'ArrowDown') { stop(); menuSel = (menuSel + 1) % menuList.length; drawMenu(); }
  else if (e.key === 'ArrowUp') { stop(); menuSel = (menuSel - 1 + menuList.length) % menuList.length; drawMenu(); }
  else if (e.key === 'Escape') { stop(); $('cmdMenu').hidden = true; }
  else if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && $('input').value.trim() !== menuList[menuSel].fill.trim())) { stop(); pickMenu(menuSel); }
}, true);

const parseVal = s => (s !== '' && !isNaN(+s) ? +s : s);
// Ejecuta el texto si es un comando; devuelve true si lo manejó (entonces no se envía a la IA)
async function runCommand(text) {
  if (!/^\/[a-z?]/i.test(text)) return false;
  const [cmd, ...rest] = text.split(/\s+/);
  const arg = rest.join(' ');
  const c = getChat(), model = $('model').value;
  try {
    switch (cmd.toLowerCase()) {
      case '/set': {
        const [what, name, ...val] = rest;
        if (what === 'system') { c.system = rest.slice(1).join(' '); $('sysPrompt').value = c.system; save(); cmdNote(t('Prompt de sistema actualizado en este chat.')); break; }
        if (what !== 'parameter' || !name || !val.length) { cmdNote(t('Uso: /set parameter <nombre> <valor>  ·  /set system <texto>'), true); break; }
        const n = name.toLowerCase();
        if (!PARAMS[n]) { cmdNote(t('Parámetro desconocido: ') + name + ' (' + Object.keys(PARAMS).join(', ') + ')', true); break; }
        const v = parseVal(val.join(' '));
        if (typeof v !== 'number') { cmdNote(t('El valor debe ser un número.'), true); break; }
        if (n === 'num_ctx') $('ctx').value = v; else if (n === 'temperature') $('temp').value = v;
        else (c.opts ||= {}).extra = { ...(c.opts.extra || {}), [n]: v };
        onOptChange(); updateCtx();
        cmdNote(`${n} = ${v}`);
        break;
      }
      case '/show': {
        const j = await dbApi('show', { method: 'POST', headers: JSON_HDR, body: JSON.stringify({ model }) });
        const d = j.details || {};
        cmdNote([model, d.family && `family: ${d.family}`, d.parameter_size && `parameters: ${d.parameter_size}`, d.quantization_level && `quantization: ${d.quantization_level}`,
          j.parameters && 'parameters:\n' + j.parameters, `chat: num_ctx=${$('ctx').value}, temperature=${$('temp').value}` + (c.opts?.extra ? ', ' + JSON.stringify(c.opts.extra) : '')].filter(Boolean).join('\n'));
        break;
      }
      case '/save': {
        const name = arg.trim();
        if (!name || /\s/.test(name)) { cmdNote(t('Uso: /save <nombre>  (sin espacios, p. ej. qwen2.5-coder:7b-32k)'), true); break; }
        cmdNote(t('Creando el modelo…'));
        const parameters = { num_ctx: +$('ctx').value, temperature: +$('temp').value, ...(c.opts?.extra || {}) };
        await dbApi('create_model', { method: 'POST', headers: JSON_HDR, body: JSON.stringify({ model: name, from: model, parameters, system: c.system || undefined }) });
        await loadModels(); $('model').value = name; localStorage.setItem('model', name);
        cmdNote(`✔ ${t('Modelo guardado:')} ${name} — ${Object.entries(parameters).map(([k, v]) => k + '=' + v).join(', ')}`);
        break;
      }
      case '/load': {
        const o = [...$('model').options].find(x => x.value === arg.trim());
        if (!o) { cmdNote(t('No existe ese modelo. Usa /list para verlos.'), true); break; }
        $('model').value = o.value; localStorage.setItem('model', o.value); $('model').dispatchEvent(new Event('change'));
        cmdNote(t('Modelo: ') + o.value);
        break;
      }
      case '/list': cmdNote([...$('model').options].map(o => '• ' + o.value).join('\n')); break;
      case '/clear': case '/bye': newChat(); break;
      case '/help': case '/?': cmdNote(COMMANDS.map(x => `${x.cmd} ${x.args}`.trim().padEnd(34) + t(x.desc)).join('\n')); break;
      default: return false; // «/algo» desconocido: se envía como texto normal
    }
  } catch (e) { cmdNote(e.message, true); }
  return true;
}
