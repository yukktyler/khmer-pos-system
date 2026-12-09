
  // 5. INVENTORY PAGE
  function inventoryPage(root) {
    const canEdit = isAdminOrOwner();
    const rows = branchInventory();
    const km = lang === "km";

    root.innerHTML = `
      <div class="notice">${canEdit
        ? (km
          ? "បញ្ចូលចំនួនដែលចង់បន្ថែម ឬដក រួចចុចប៊ូតុងខាងក្រោម។ រាល់ការកែតម្រូវត្រូវបានកត់ត្រាក្នុង stock_movements។"
          : "Enter a quantity, then add or remove stock. Every adjustment is logged in stock_movements.")
        : t("staff_only_notice")}</div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>PRODUCT</th>
              <th>BARCODE</th>
              <th>ON HAND</th>
              <th>MIN STOCK</th>
              ${canEdit ? (km ? "<th>កែស្តុក</th>" : "<th>ADJUST STOCK</th>") : ""}
            </tr>
          </thead>
          <tbody>
            ${rows.map(x => `
              <tr>
                <td><b>${esc(x.products?.name || "")}</b></td>
                <td><code>${esc(x.products?.sku || "")}</code></td>
                <td><b>${x.quantity}</b></td>
                <td>${x.products?.min_stock ?? 0}</td>
                ${canEdit ? `<td>
                  <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;min-width:210px">
                    <input
                      type="number"
                      min="1"
                      step="1"
                      inputmode="numeric"
                      placeholder="${km ? "ចំនួន" : "Qty"}"
                      aria-label="${km ? "ចំនួនស្តុក" : "Stock quantity"}"
                      data-adjust-qty="${x.product_id}"
                      style="width:82px;min-width:70px"
                    >
                    <button type="button" class="mini"
                      data-adjust-input="${x.product_id}"
                      data-mode="add">
                      ${km ? "＋ បន្ថែម" : "＋ Add"}
                    </button>
                    <button type="button" class="mini"
                      data-adjust-input="${x.product_id}"
                      data-mode="remove">
                      ${km ? "− ដក" : "− Remove"}
                    </button>
                  </div>
                </td>` : ""}
              </tr>
            `).join("") || `
              <tr>
                <td colspan="${canEdit ? 5 : 4}" class="empty">
                  ${t("no_data")}
                </td>
              </tr>
            `}
          </tbody>
        </table>
      </div>
    `;

    if (!canEdit) return;

    const adjustStock = async (productId, delta, note, button) => {
      if (
        !Number.isSafeInteger(delta) ||
        delta === 0 ||
        Math.abs(delta) > 2147483647
      ) {
        toast(km
          ? "សូមបញ្ចូលចំនួនគត់ត្រឹមត្រូវ"
          : "Enter a valid whole-number quantity.");
        return false;
      }

      if (button) button.disabled = true;

      try {
        const { error } = await cloud.rpc("admin_adjust_stock", {
          p_branch_id: currentBranch,
          p_product_id: productId,
          p_delta: delta,
          p_note: note
        });

        if (error) throw error;

        await refresh();

        toast(km
          ? "បានរក្សាទុកការកែស្តុកជោគជ័យ"
          : "Stock adjustment saved.");

        return true;
      } catch (err) {
        if (button) button.disabled = false;
        fail(err);
        return false;
      }
    };

    root.querySelectorAll("[data-adjust-input]").forEach(button => {
      button.onclick = async () => {
        const productId = button.dataset.adjustInput;

        const input = root.querySelector(
          `[data-adjust-qty="${productId}"]`
        );

        const amount = Number(input?.value);

        if (
          !Number.isSafeInteger(amount) ||
          amount <= 0 ||
          amount > 2147483647
        ) {
          toast(km
            ? "សូមបញ្ចូលចំនួនគត់ធំជាង 0"
            : "Please enter a whole number greater than 0.");

          input?.focus();
          return;
        }

        const delta = button.dataset.mode === "remove"
          ? -amount
          : amount;

        const saved = await adjustStock(
          productId,
          delta,
          button.dataset.mode === "remove"
            ? "Manual stock removal"
            : "Manual stock addition",
          button
        );

        if (saved) input.value = "";
      };
    });
  }
