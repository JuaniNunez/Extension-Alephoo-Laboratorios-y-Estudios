// ============================================================================
// URL DE TU REPOSITORIO EN GITHUB PAGES
// ============================================================================
const GITHUB_CONFIG_URL = "https://juaninunez.github.io/Extension-Alephoo-Laboratorios-y-Estudios/config.json";

const STORAGE_KEY_CONFIG = "cepem_config_remota_v1";
const STORAGE_KEY_PROFESIONAL = "cepem_profesional_activo";

const CONFIG_FALLBACK = {
  estudiosGenerales: ["Hemograma", "Glucemia", "Uremia", "Creatininemia", "Orina Completa"],
  plantillas: {},
  profesionales: []
};

let configActual = CONFIG_FALLBACK;
try {
  const guardada = localStorage.getItem(STORAGE_KEY_CONFIG);
  if (guardada) configActual = JSON.parse(guardada);
} catch (e) {}

// ============================================================================
// UTILIDADES GENERALES Y LOCALIZACIÓN DE CAMPO DE PRESCRIPCIÓN
// ============================================================================
function escribirEnFramework(elemento, texto) {
  const prototipo = elemento.tagName === "TEXTAREA"
    ? window.HTMLTextAreaElement.prototype
    : window.HTMLInputElement.prototype;
  const setterNativo = Object.getOwnPropertyDescriptor(prototipo, "value").set;
  setterNativo.call(elemento, texto);
  elemento.dispatchEvent(new Event("input", { bubbles: true }));
  elemento.dispatchEvent(new Event("change", { bubbles: true }));
}

function normalizarTexto(str) {
  return (str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .trim();
}

function buscarCampoPrescripcion() {
  const textareas = Array.from(document.querySelectorAll("textarea"));
  for (const ta of textareas) {
    if (ta.offsetParent === null) continue;
    const ph = normalizarTexto(ta.getAttribute("placeholder") || "");
    if (ph.includes("detalle de la prescripcion") || ph.includes("prescripcion")) {
      return ta;
    }
    const contenedor = ta.closest("div");
    if (contenedor && normalizarTexto(contenedor.textContent).includes("prescripcion")) {
      return ta;
    }
  }
  return null;
}

// ============================================================================
// SINCRONIZACIÓN AUTOMÁTICA CON GITHUB
// ============================================================================
async function sincronizarConfigDesdeGitHub() {
  if (!GITHUB_CONFIG_URL) return;
  try {
    const respuesta = await fetch(GITHUB_CONFIG_URL + "?t=" + Date.now(), { cache: "no-store" });
    if (!respuesta.ok) return;
    const nuevaConfig = await respuesta.json();
    if (nuevaConfig && Array.isArray(nuevaConfig.estudiosGenerales)) {
      configActual = nuevaConfig;
      localStorage.setItem(STORAGE_KEY_CONFIG, JSON.stringify(nuevaConfig));
      construirGrillaModal();
      perfilRenderizadoId = "__forzar_recarga__";
      renderizarBotonesParaProfesional();
      console.log("[CEPEM Ext] Configuración actualizada desde GitHub. Versión:", nuevaConfig.version || "s/v");
    }
  } catch (err) {
    console.warn("[CEPEM Ext] Usando caché local (sin conexión a GitHub):", err);
  }
}

// ============================================================================
// DETECCIÓN DE PROFESIONAL
// ============================================================================
let profesionalCache = "";
try {
  profesionalCache = localStorage.getItem(STORAGE_KEY_PROFESIONAL) || sessionStorage.getItem(STORAGE_KEY_PROFESIONAL) || "";
} catch (e) {}

const TEXTOS_IGNORADOS = new Set([
  "atencion medica", "historia clinica", "resumen del dia",
  "mis horarios", "buscar turno disponible", "cepem consultorios medicos",
  "indicaciones medicas", "datos del prescriptor", "datos del paciente"
]);

function esNombreProfesionalValido(texto) {
  const norm = normalizarTexto(texto);
  if (!norm || norm.length < 4 || norm.length > 80) return false;
  if (TEXTOS_IGNORADOS.has(norm) || norm.startsWith("cepem ")) return false;
  return true;
}

if (!esNombreProfesionalValido(profesionalCache)) profesionalCache = "";

function guardarProfesionalDetectado(nombre) {
  const limpio = (nombre || "").trim();
  if (!esNombreProfesionalValido(limpio)) return;
  if (limpio !== profesionalCache) {
    profesionalCache = limpio;
    try {
      localStorage.setItem(STORAGE_KEY_PROFESIONAL, limpio);
      sessionStorage.setItem(STORAGE_KEY_PROFESIONAL, limpio);
    } catch (e) {}
  }
}

function obtenerDocumentosAccesibles() {
  const docs = [document];
  try {
    if (window.top && window.top.document && window.top.document !== document) {
      docs.push(window.top.document);
    }
  } catch (e) {}
  return docs;
}

function detectarProfesionalEnPantalla() {
  const docs = obtenerDocumentosAccesibles();
  const listaProfesionales = configActual.profesionales || [];

  for (const doc of docs) {
    const candidatosTitulo = Array.from(doc.querySelectorAll("h1, h2, h3, h4, h5, div, span, p"));
    for (const el of candidatosTitulo) {
      if (el.closest("nav, header, .navbar")) continue;
      if (normalizarTexto(el.textContent) === "atencion medica") {
        let siguiente = el.nextElementSibling;
        if (siguiente && siguiente.innerText) {
          const primeraLinea = siguiente.innerText.split(/\r?\n/).map(l => l.trim()).filter(Boolean)[0];
          if (esNombreProfesionalValido(primeraLinea)) {
            guardarProfesionalDetectado(primeraLinea);
            return profesionalCache;
          }
        }
        const contenedor = el.parentElement?.parentElement || el.parentElement;
        if (contenedor && contenedor.innerText) {
          const lineas = contenedor.innerText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
          const idx = lineas.findIndex(l => normalizarTexto(l) === "atencion medica");
          if (idx !== -1 && esNombreProfesionalValido(lineas[idx + 1])) {
            guardarProfesionalDetectado(lineas[idx + 1]);
            return profesionalCache;
          }
        }
      }
    }

    const nodos = Array.from(doc.querySelectorAll("h1, h2, h3, h4, h5, span, div, p, label, strong, b, button, [title], [aria-label]"));
    for (const el of nodos) {
      const candidato = (el.getAttribute("title") || el.getAttribute("aria-label") || el.textContent || "").trim();
      if (!esNombreProfesionalValido(candidato)) continue;
      const norm = normalizarTexto(candidato);
      const coincide = listaProfesionales.find(p =>
        (p.tokensNombre || []).every(token => norm.includes(normalizarTexto(token)))
      );
      if (coincide) {
        guardarProfesionalDetectado(candidato);
        return profesionalCache;
      }
    }
  }
  return profesionalCache;
}

function obtenerPerfilProfesionalActivo() {
  const nombreActual = detectarProfesionalEnPantalla();
  const norm = normalizarTexto(nombreActual);
  if (!norm) return null;

  const listaProfesionales = configActual.profesionales || [];
  const perfil = listaProfesionales.find(p =>
    (p.tokensNombre || []).every(token => norm.includes(normalizarTexto(token)))
  );
  if (!perfil) return null;

  const botones = (configActual.plantillas && configActual.plantillas[perfil.plantilla]) || perfil.botones || [];
  return { id: perfil.id, botones };
}

// ============================================================================
// MODAL GENERAL: CARGAR ESTUDIOS DE LABORATORIO
// ============================================================================
const modal = document.createElement("div");
modal.id = "modal-cepem-lab";
modal.style.cssText = `
  display: none; position: fixed; top: 50%; left: 50%;
  transform: translate(-50%, -50%); z-index: 999999;
  background: #fff; border: 2px solid #0056b3; border-radius: 10px;
  padding: 14px 16px; width: 84vw; max-width: 1120px; max-height: 92vh; overflow-y: auto;
  box-shadow: 0 15px 35px rgba(0,0,0,0.6); font-family: Arial, sans-serif;
`;

modal.innerHTML = `
  <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #ddd; padding-bottom:6px; margin-bottom:8px;">
    <h3 style="margin:0; color:#0056b3; font-size:15px;">Seleccionar Estudios de Laboratorio - CEPEM</h3>
    <button type="button" id="lab-limpiar" style="font-size:12px; padding:3px 10px; cursor:pointer;">Limpiar todo</button>
  </div>
  <input type="text" id="lab-filtro" style="width:99%; padding:5px 8px; margin-bottom:8px; border:1px solid #0056b3; border-radius:4px; font-size:12px;" placeholder="🔍 Buscar estudio...">
  <div id="lab-grilla" style="display:grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap:2px 8px; max-height:320px; overflow-y:auto; border:1px solid #eee; padding:8px;"></div>
  <div style="margin-top:8px; font-size:13px; font-weight:bold; color:#0056b3;">
    N° de determinaciones (<span id="lab-contador">0</span>)
  </div>
  <div style="margin-top:5px;">
    <label style="font-size:12px; font-weight:bold;">Otros / Observaciones (opcional):</label>
    <input type="text" id="lab-otros" style="width:99%; padding:5px; margin-top:2px; font-size:12px;" placeholder="Ej: En ayunas 12 hs...">
  </div>
  <div style="margin-top:10px; display:flex; justify-content:flex-end; gap:10px;">
    <button type="button" id="lab-cerrar" style="padding:7px 14px; border:1px solid #ccc; background:#f8f9fa; border-radius:5px; cursor:pointer;">Cancelar</button>
    <button type="button" id="lab-insertar" style="padding:7px 16px; background:#28a745; color:#fff; border:none; border-radius:5px; font-weight:bold; cursor:pointer;">
      Insertar en Prescripción
    </button>
  </div>
`;
document.body.appendChild(modal);

function construirGrillaModal() {
  const estudiosOrdenados = [...(configActual.estudiosGenerales || [])]
    .sort((a, b) => a.localeCompare(b, "es", { sensitivity: "base" }));

  const grilla = document.getElementById("lab-grilla");
  if (!grilla) return;

  grilla.innerHTML = estudiosOrdenados.map(est => `
    <label style="display:flex; align-items:center; font-size:11.5px; cursor:pointer; padding:2px 0; line-height:1.15;" title="${est}">
      <input type="checkbox" value="${est}" class="chk-lab" style="margin-right:5px; transform:scale(1.05); flex-shrink:0;">
      <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${est}</span>
    </label>
  `).join("");
  actualizarContador();
}

function actualizarContador() {
  const cantidad = document.querySelectorAll(".chk-lab:checked").length;
  const el = document.getElementById("lab-contador");
  if (el) el.innerText = cantidad;
}

construirGrillaModal();

document.getElementById("lab-grilla").addEventListener("change", (e) => {
  if (e.target.classList.contains("chk-lab")) actualizarContador();
});

// ============================================================================
// CONTENEDOR DE BOTONES EN OTRAS INDICACIONES / PRESCRIPCIÓN
// ============================================================================
const contenedorBotonesReceta = document.createElement("div");
contenedorBotonesReceta.id = "cepem-botones-inline";
contenedorBotonesReceta.style.cssText = `
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
  margin: 4px 0 6px 0;
`;

const btnAbrirGeneral = document.createElement("button");
btnAbrirGeneral.id = "btn-cepem-lab-inline";
btnAbrirGeneral.type = "button";
btnAbrirGeneral.innerText = "📋 Cargar Estudios de Laboratorio";
btnAbrirGeneral.style.cssText = `
  width: fit-content;
  background: #0056b3; color: #fff; border: none; padding: 5px 10px;
  border-radius: 5px; font-size: 12px; font-weight: bold; cursor: pointer;
  box-shadow: 0 2px 4px rgba(0,0,0,0.15);
`;
btnAbrirGeneral.onclick = () => { modal.style.display = "block"; };

const tooltipPlantilla = document.createElement("div");
tooltipPlantilla.id = "cepem-tooltip-plantilla";
tooltipPlantilla.style.cssText = `
  display: none; position: fixed; z-index: 9999999;
  background: #1e293b; color: #f8fafc; padding: 8px 12px;
  border-radius: 6px; font-size: 12px; line-height: 1.4;
  box-shadow: 0 8px 20px rgba(0,0,0,0.35); pointer-events: none;
  max-width: 460px; border: 1px solid #334155; font-family: Arial, sans-serif;
`;
document.body.appendChild(tooltipPlantilla);

let perfilRenderizadoId = "__init__";

function renderizarBotonesParaProfesional() {
  const perfil = obtenerPerfilProfesionalActivo();
  const nuevoId = perfil ? `${perfil.id}_${(configActual.version || "")}` : `general_${(configActual.version || "")}`;

  if (perfilRenderizadoId === nuevoId && contenedorBotonesReceta.children.length > 0) {
    return;
  }

  perfilRenderizadoId = nuevoId;
  contenedorBotonesReceta.innerHTML = "";
  contenedorBotonesReceta.appendChild(btnAbrirGeneral);

  if (perfil && Array.isArray(perfil.botones)) {
    perfil.botones.forEach((btnCfg) => {
      const btnCustom = document.createElement("button");
      btnCustom.type = "button";
      btnCustom.innerText = `${btnCfg.icono || "⚡"} ${btnCfg.titulo}`;
      btnCustom.style.cssText = `
        width: fit-content;
        background: #6f42c1; color: #fff; border: none; padding: 5px 11px;
        border-radius: 5px; font-size: 12px; font-weight: bold; cursor: pointer;
        box-shadow: 0 2px 4px rgba(0,0,0,0.15);
      `;

      btnCustom.addEventListener("mouseenter", () => {
        const listaHTML = (btnCfg.items || []).map(item => `<div>• ${item}</div>`).join("");
        tooltipPlantilla.innerHTML = `
          <div style="font-weight:bold; color:#93c5fd; margin-bottom:4px;">${btnCfg.encabezado}</div>
          ${listaHTML}
        `;
        tooltipPlantilla.style.display = "block";

        const rect = btnCustom.getBoundingClientRect();
        tooltipPlantilla.style.left = `${rect.left}px`;
        tooltipPlantilla.style.top = `${Math.max(8, rect.top - tooltipPlantilla.offsetHeight - 8)}px`;
      });

      btnCustom.addEventListener("mouseleave", () => {
        tooltipPlantilla.style.display = "none";
      });

      btnCustom.addEventListener("click", () => {
        tooltipPlantilla.style.display = "none";
        insertarPlantillaSinNumerar(btnCfg);
      });

      contenedorBotonesReceta.appendChild(btnCustom);
    });
  }
}

function insertarPlantillaSinNumerar(btnCfg) {
  const campoPrescripcion = buscarCampoPrescripcion();
  if (!campoPrescripcion) {
    alert("No se encontró el campo de prescripción / indicaciones activo en pantalla.");
    return;
  }

  const bloqueTexto = btnCfg.encabezado + "\n" + (btnCfg.items || []).join("\n");
  const previo = campoPrescripcion.value.trim();
  const nuevoValor = previo ? previo + "\n\n" + bloqueTexto : bloqueTexto;

  escribirEnFramework(campoPrescripcion, nuevoValor);
  campoPrescripcion.dispatchEvent(new Event("blur", { bubbles: true }));
}

// ============================================================================
// EVENTOS DEL MODAL GENERAL
// ============================================================================
document.getElementById("lab-cerrar").onclick = () => { modal.style.display = "none"; };

document.getElementById("lab-limpiar").onclick = () => {
  document.querySelectorAll(".chk-lab").forEach(cb => cb.checked = false);
  document.getElementById("lab-otros").value = "";
  actualizarContador();
};

document.getElementById("lab-filtro").oninput = (e) => {
  const q = e.target.value.toLowerCase();
  document.querySelectorAll("#lab-grilla label").forEach(lbl => {
    lbl.style.display = lbl.innerText.toLowerCase().includes(q) ? "flex" : "none";
  });
};

function limpiarBloqueAnterior(textoActual) {
  const lineas = textoActual.split(/\r?\n/);
  const resultado = [];
  let enBloqueLab = false;

  for (const linea of lineas) {
    const limpia = linea.trim();
    if (limpia === "Solicito Laboratorio:") {
      enBloqueLab = true;
      continue;
    }
    if (enBloqueLab) {
      if (/^\d+\.\s/.test(limpia) || limpia.startsWith("Observaciones:")) continue;
      if (limpia === "") { enBloqueLab = false; continue; }
      enBloqueLab = false;
    }
    if (limpia.startsWith("Observaciones:")) continue;
    resultado.push(linea);
  }
  return resultado.join("\n").trim();
}

document.getElementById("lab-insertar").onclick = () => {
  const seleccionados = Array.from(document.querySelectorAll(".chk-lab:checked")).map(cb => cb.value);
  const otros = document.getElementById("lab-otros").value.trim();

  if (seleccionados.length === 0 && !otros) {
    alert("Seleccioná al menos un estudio.");
    return;
  }

  let lineas = [];
  if (seleccionados.length > 0) {
    const listaNumerada = seleccionados.map((est, idx) => (idx + 1) + ". " + est).join("\n");
    lineas.push("Solicito Laboratorio:\n" + listaNumerada);
  }
  if (otros) lineas.push("Observaciones: " + otros);
  const bloqueLab = lineas.join("\n");

  const campoPrescripcion = buscarCampoPrescripcion();
  if (!campoPrescripcion) {
    alert("No se encontró el campo 'Prescripción' activo en pantalla.");
    return;
  }

  const textoBase = limpiarBloqueAnterior(campoPrescripcion.value);
  const nuevoValor = textoBase ? textoBase + "\n\n" + bloqueLab : bloqueLab;

  escribirEnFramework(campoPrescripcion, nuevoValor);
  campoPrescripcion.dispatchEvent(new Event("blur", { bubbles: true }));
  modal.style.display = "none";
};

// ============================================================================
// INICIO Y VIGILANTE DEL DOM
// ============================================================================
sincronizarConfigDesdeGitHub();

function sincronizarInterfaz() {
  detectarProfesionalEnPantalla();

  const campoPrescripcion = buscarCampoPrescripcion();
  if (campoPrescripcion) {
    renderizarBotonesParaProfesional();
    if (!document.getElementById("cepem-botones-inline")) {
      campoPrescripcion.parentNode.insertBefore(contenedorBotonesReceta, campoPrescripcion);
    }
  } else {
    const contExistente = document.getElementById("cepem-botones-inline");
    if (contExistente) contExistente.remove();
    modal.style.display = "none";
    tooltipPlantilla.style.display = "none";
  }
}

const observador = new MutationObserver(sincronizarInterfaz);
observador.observe(document.body, { childList: true, subtree: true, attributes: true });
setInterval(sincronizarInterfaz, 1000);
