import { get, post } from "../api.js";
import { hasPermission } from "../state.js";
import { dateTime, escapeHtml, notify, statusBadge } from "../ui.js";

function localDate() {
  const now = new Date();
  const pad = value => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function rowsHtml(items) {
  return items.map(order => `
    <tr>
      <td><input class="print-order" type="checkbox" value="${order.id}" data-contact-complete="${order.contact_complete}" checked aria-label="Seleccionar pedido ${order.id}"></td>
      <td><strong>#${order.id}</strong><br><span class="small">${dateTime(order.created_at)}</span></td>
      <td>${escapeHtml(order.client_name || "Consumidor final")}</td>
      <td>${escapeHtml(order.address || "Sin dirección")}<br><span class="small">${escapeHtml(order.phone || "Sin teléfono")}</span></td>
      <td>${order.item_lines} productos · ${order.units} unidades</td>
      <td>${statusBadge(order.sale_stage)}</td>
      <td>${order.correo_imported_at ? statusBadge("IMPORTADO") : order.correo_error ? `<span title="${escapeHtml(order.correo_error)}">${statusBadge("ERROR")}</span>` : statusBadge("PENDIENTE")}</td>
    </tr>`).join("") || `<tr><td colspan="7">No hay pedidos o ventas activos en este período.</td></tr>`;
}

function selectedOrders() {
  return [...document.querySelectorAll(".print-order:checked")];
}

function updateSelectionCount() {
  const count = selectedOrders().length;
  document.getElementById("selectionCount").textContent = `${count} seleccionados`;
}

async function openPrint(path, saleIds) {
  const win = window.open("", "_blank");
  if (!win) {
    notify("El navegador bloqueó la pestaña de impresión.", true);
    return;
  }
  win.document.write("<p style='font:16px Arial;padding:24px'>Preparando impresión…</p>");
  try {
    const documentHtml = await post(path, { sale_ids: saleIds });
    win.document.open();
    win.document.write(documentHtml);
    win.document.close();
  } catch (error) {
    win.close();
    notify(error.message, true);
  }
}

export async function renderImpresion() {
  const today = localDate();
  const initial = await get(`/api/v1/printing/orders?date_from=${today}&date_to=${today}`);
  return {
    html: `<div class="page-header"><div><div class="module-kicker">IMPRESIÓN MASIVA</div><h2>Impresión</h2><p>Etiquetas de reparto y hojas de preparación, listas para imprimir en lote.</p></div></div>
      <section class="card toolbar">
        <label>Desde<input type="date" id="printDateFrom" value="${today}"></label>
        <label>Hasta<input type="date" id="printDateTo" value="${today}"></label>
        <button class="button button-primary" id="loadPrintOrders">Buscar</button>
      </section>
      <section class="card section-card">
        <div class="section-card-header"><div><h2>Pedidos y ventas</h2><p class="small" id="selectionCount">${initial.items.length} seleccionados</p></div><div class="inline-actions"><button class="button button-ghost button-small" id="selectAll">Seleccionar todos</button><button class="button button-ghost button-small" id="selectNone">Quitar selección</button></div></div>
        <div class="table-wrap"><table><thead><tr><th></th><th>Pedido</th><th>Cliente</th><th>Entrega</th><th>Contenido</th><th>Tipo</th><th>MiCorreo</th></tr></thead><tbody id="printOrdersBody">${rowsHtml(initial.items)}</tbody></table></div>
      </section>
      <section class="grid grid-2 section-card">
        <article class="card card-pad"><div class="module-kicker">REPARTO</div><h2>Etiquetas de entrega</h2><p>Nombre, dirección y teléfono. No muestra productos ni precios. Imprime dos etiquetas por hoja A4.</p><button class="button button-primary" id="printDelivery">Imprimir seleccionados</button></article>
        <article class="card card-pad"><div class="module-kicker">ARMADO</div><h2>Hojas de preparación</h2><p>Productos, cantidades y casilleros para tildar. No muestra precios. Imprime en lote.</p><button class="button button-primary" id="printPicking">Imprimir seleccionados</button></article>
        ${hasPermission("shipping.import") ? `<article class="card card-pad"><div class="module-kicker">CORREO ARGENTINO</div><h2>Importar a MiCorreo</h2><p>Crea las órdenes seleccionadas como pendientes. Máximo diez por envío; después se ajustan y pagan en MiCorreo.</p><button class="button button-primary" id="importCorreo">Importar seleccionados</button></article>` : ""}
      </section>`,
    mount() {
      const body = document.getElementById("printOrdersBody");
      const bindChecks = () => document.querySelectorAll(".print-order").forEach(input => input.addEventListener("change", updateSelectionCount));
      bindChecks();
      document.getElementById("loadPrintOrders").addEventListener("click", async () => {
        try {
          const from = document.getElementById("printDateFrom").value;
          const to = document.getElementById("printDateTo").value;
          const result = await get(`/api/v1/printing/orders?date_from=${from}&date_to=${to}`);
          body.innerHTML = rowsHtml(result.items);
          bindChecks();
          updateSelectionCount();
        } catch (error) { notify(error.message, true); }
      });
      document.getElementById("selectAll").addEventListener("click", () => {
        document.querySelectorAll(".print-order").forEach(input => { input.checked = true; });
        updateSelectionCount();
      });
      document.getElementById("selectNone").addEventListener("click", () => {
        document.querySelectorAll(".print-order").forEach(input => { input.checked = false; });
        updateSelectionCount();
      });
      document.getElementById("printDelivery").addEventListener("click", () => {
        const selected = selectedOrders();
        if (!selected.length) return notify("Seleccioná al menos un pedido.", true);
        const incomplete = selected.filter(input => input.dataset.contactComplete !== "true");
        if (incomplete.length) return notify("Hay pedidos sin nombre, dirección o teléfono.", true);
        openPrint("/api/v1/printing/delivery-labels", selected.map(input => Number(input.value)));
      });
      document.getElementById("printPicking").addEventListener("click", () => {
        const selected = selectedOrders();
        if (!selected.length) return notify("Seleccioná al menos un pedido.", true);
        openPrint("/api/v1/printing/picking-lists", selected.map(input => Number(input.value)));
      });
      document.getElementById("importCorreo")?.addEventListener("click", async () => {
        const selected = selectedOrders();
        if (!selected.length) return notify("Seleccioná al menos un pedido.", true);
        if (selected.length > 10) return notify("MiCorreo permite importar hasta diez pedidos por vez.", true);
        if (!confirm(`¿Importar ${selected.length} pedido${selected.length === 1 ? "" : "s"} a MiCorreo?`)) return;
        try {
          const result = await post("/api/v1/shipping/import", { sale_ids: selected.map(input => Number(input.value)) });
          notify(`${result.imported} importados · ${result.failed} con datos pendientes.`);
          document.getElementById("loadPrintOrders").click();
        } catch (error) { notify(error.message, true); }
      });
    },
  };
}
