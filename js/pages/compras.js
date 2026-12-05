import { get, post } from "../api.js";
import { hasPermission } from "../state.js";
import { dateTime, escapeHtml, formValue, money, notify, openDialog, statusBadge } from "../ui.js";

const refresh = () => window.dispatchEvent(new HashChangeEvent("hashchange"));
const options = products => products.filter(product => product.active).map(product => `<option value="${escapeHtml(product.id)}">${escapeHtml(product.brand)} ${escapeHtml(product.model)}</option>`).join("");
const line = products => `<div class="line-item"><label>Producto<select name="product_id" required><option value="">Elegir…</option>${options(products)}</select></label><label>Cantidad<input name="quantity" type="number" min="1" value="1" required></label><label>Costo unitario<input name="unit_cost" type="number" min="0" step="0.01" required></label><button type="button" class="icon-button remove-line">×</button></div>`;

function form(products) {
  return `<form class="dialog-form"><div class="dialog-header"><div><h2>Nueva compra</h2><p>Al confirmar, las cantidades ingresan automáticamente al stock.</p></div><button type="button" class="icon-button" data-close>×</button></div><label>Proveedor<input name="supplier" required></label><div><h3>Productos</h3><div class="line-items" id="purchaseLines">${line(products)}</div><button type="button" class="button button-ghost button-small" id="addPurchaseLine">+ Producto</button></div><label>Observaciones<textarea name="notes"></textarea></label><div class="dialog-actions"><button type="button" class="button button-ghost" data-close>Cancelar</button><button type="submit" class="button button-primary">Registrar compra</button></div></form>`;
}

function suggestionsHtml(data) {
  const rows = data.items.map(item => `<tr>
    <td><strong>${escapeHtml(item.brand)}</strong><br><span class="small">${escapeHtml(item.model)}</span></td>
    <td>${item.stock}</td><td>${item.units_30}</td>
    <td>${item.stock_coverage_days == null ? "—" : `${item.stock_coverage_days} días`}</td>
    <td>${escapeHtml(item.trend)}<br><span class="small">${escapeHtml(item.seasonality)}</span></td>
    <td>${statusBadge(item.priority)}</td><td><strong>+${item.suggested_quantity}</strong></td>
    <td>${escapeHtml(item.reason)}</td>
  </tr>`).join("");
  return `<div class="section-card-header"><div><h2>Sugerencia de compra</h2><p class="small">Analiza ventas de ${data.lookback_days} días, tendencia reciente, temporada histórica y stock para cubrir ${data.coverage_days} días. No consume OpenAI.</p></div><label>Cobertura<select id="suggestionCoverage"><option value="30" ${data.coverage_days === 30 ? "selected" : ""}>30 días</option><option value="45" ${data.coverage_days === 45 ? "selected" : ""}>45 días</option><option value="60" ${data.coverage_days === 60 ? "selected" : ""}>60 días</option><option value="90" ${data.coverage_days === 90 ? "selected" : ""}>90 días</option></select></label></div>
    <div class="table-wrap"><table><thead><tr><th>Producto</th><th>Stock</th><th>Vendido 30 días</th><th>Cobertura</th><th>Tendencia</th><th>Prioridad</th><th>Sugerido</th><th>Motivo</th></tr></thead><tbody>${rows || `<tr><td colspan="8">Todavía no hay productos que requieran reposición según el historial disponible.</td></tr>`}</tbody></table></div>`;
}

function bindSuggestionCoverage() {
  document.getElementById("suggestionCoverage")?.addEventListener("change", async event => {
    const root = document.getElementById("purchaseSuggestions");
    const coverage = event.target.value;
    root.innerHTML = `<div class="loading">Recalculando…</div>`;
    try {
      root.innerHTML = suggestionsHtml(await get(`/api/v1/reports/purchase-suggestions?coverage_days=${coverage}`));
      bindSuggestionCoverage();
    } catch (error) { root.innerHTML = `<div class="card-pad"><p>${escapeHtml(error.message)}</p></div>`; }
  });
}

export async function renderCompras() {
  const [{ items: purchases }, { items: products }, suggestions] = await Promise.all([
    get("/api/v1/purchases"),
    get("/api/v1/products"),
    get("/api/v1/reports/purchase-suggestions"),
  ]);
  return {
    html: `<div class="page-header"><div><div class="module-kicker">COMPRAS</div><h2>Compras</h2><p>Proveedor, costos e ingreso automático de mercadería.</p></div>${hasPermission("purchases.create") ? `<button class="button button-primary" id="newPurchase">+ Nueva compra</button>` : ""}</div>
      <section class="card" id="purchaseSuggestions">${suggestionsHtml(suggestions)}</section>
      <section class="card section-card"><div class="section-card-header"><div><h2>Compras registradas</h2><p class="small">Altas de mercadería y costos históricos.</p></div></div><div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Proveedor</th><th>Total</th><th>Usuario</th><th>Estado</th><th></th></tr></thead><tbody>${purchases.map(purchase => `<tr><td>${dateTime(purchase.created_at)}</td><td>${escapeHtml(purchase.supplier)}</td><td>${money(purchase.total)}</td><td>${escapeHtml(purchase.user_name)}</td><td>${statusBadge(purchase.status)}</td><td>${hasPermission("purchases.void") && purchase.status !== "VOID" ? `<button class="button button-ghost button-small" data-void="${purchase.id}">Anular</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="6">Sin compras todavía.</td></tr>`}</tbody></table></div></section>`,
    mount() {
      bindSuggestionCoverage();
      document.getElementById("newPurchase")?.addEventListener("click", () => {
        const dialog = openDialog(form(products), async (data, formEl) => {
          const items = [...formEl.querySelectorAll(".line-item")].map(row => ({
            product_id: row.querySelector('[name="product_id"]').value,
            quantity: Number(row.querySelector('[name="quantity"]').value),
            unit_cost: Number(row.querySelector('[name="unit_cost"]').value),
          }));
          await post("/api/v1/purchases", { supplier: formValue(data, "supplier"), items, notes: formValue(data, "notes") || null });
          notify("Compra registrada e incorporada al stock.");
          refresh();
        });
        const bind = () => dialog.querySelectorAll(".remove-line").forEach(button => {
          button.onclick = () => { if (dialog.querySelectorAll(".line-item").length > 1) button.closest(".line-item").remove(); };
        });
        bind();
        dialog.querySelector("#addPurchaseLine").onclick = () => {
          dialog.querySelector("#purchaseLines").insertAdjacentHTML("beforeend", line(products));
          bind();
        };
      });
      document.querySelectorAll("[data-void]").forEach(button => button.addEventListener("click", async () => {
        if (!confirm("¿Anular esta compra y descontar el stock ingresado?")) return;
        try {
          await post(`/api/v1/purchases/${button.dataset.void}/void`, {});
          notify("Compra anulada.");
          refresh();
        } catch (error) { notify(error.message, true); }
      }));
    },
  };
}
