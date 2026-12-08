
/* =====================================================
   AMBA SISILA MANAGEMENT SYSTEM
   Supabase + Authentication + POS
   Employee Account Approval + Permissions
   Version 1.1
===================================================== */

/* ================= SUPABASE CONFIG ================= */

const SUPABASE_URL = "https://wazmcrsdzehterjkyeqt.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_pxnXrMQ7wDKH5bvizimAKw_ELu-HO-t";

const db = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY
);

/* ================= GLOBAL VARIABLES ================= */

let currentUser = null;
let currentProfile = null;
let currentPage = "dashboard";

let cart = [];
let selectedPaymentMethod = "cash";
let selectedCategory = "all";
let currentLanguage = localStorage.getItem("amba_language") || "si";
let lastReceipt = null;

const $ = (id) => document.getElementById(id);

const money = (amount) =>
  "Rs. " + Number(amount || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

const today = () => {
  const d = new Date();
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0")
  ].join("-");
};

const escapeHTML = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);

const isOwner = () =>
  currentProfile?.role === "owner" &&
  currentProfile?.active === true &&
  currentProfile?.approval_status === "approved";

const canCreateEmployees = () =>
  isOwner() ||
  (
    currentProfile?.role === "employee" &&
    currentProfile?.active === true &&
    currentProfile?.approval_status === "approved" &&
    currentProfile?.can_create_employees === true
  );

const text = (si, en) =>
  currentLanguage === "si" ? si : en;

function notify(message, type = "success") {
  const old = $("appNotice");
  if (old) old.remove();

  const notice = document.createElement("div");
  notice.id = "appNotice";
  notice.className = `alert alert-${type === "error" ? "error" : "success"}`;
  notice.textContent = message;

  const content = $("pageContent");
  if (content) content.prepend(notice);

  setTimeout(() => notice.remove(), 4500);
}

function showError(error, fallback = "Something went wrong.") {
  console.error(error);
  notify(error?.message || fallback, "error");
}

/* ================= AUTHENTICATION ================= */

async function loginUser(event) {
  event?.preventDefault();

  const username = $("loginUsername")?.value.trim();
  const password = $("loginPassword")?.value;
  const message = $("loginMessage");
  const button = $("loginButton");

  if (!username || !password) {
    if (message) message.textContent =
      "Username සහ Password ඇතුළත් කරන්න.";
    return;
  }

  if (button) {
    button.disabled = true;
    button.textContent = "Please wait...";
  }

  if (message) message.textContent = "";

  try {
    const { data: email, error: emailError } =
      await db.rpc("get_login_email", {
        p_username: username
      });

    if (emailError) throw emailError;

    if (!email) {
      throw new Error(
        "Username එක හමු වුණේ නැහැ. නැතිනම් Account එක තවම Owner අනුමත කර නැහැ."
      );
    }

    const { data, error } = await db.auth.signInWithPassword({
      email,
      password
    });

    if (error) throw error;

    currentUser = data.user;

    await loadUserProfile();

    if (
      !currentProfile ||
      currentProfile.active !== true ||
      currentProfile.approval_status !== "approved"
    ) {
      await db.auth.signOut();
      currentUser = null;
      currentProfile = null;

      throw new Error(
        "මෙම Account එක තවම අනුමත කර නැත හෝ අක්‍රිය කර ඇත."
      );
    }

    if (!["owner", "employee"].includes(currentProfile.role)) {
      await db.auth.signOut();
      currentUser = null;
      currentProfile = null;

      throw new Error("මෙම Account එකට අවසර නැත.");
    }

    await openApplication();

  } catch (error) {
    if (message) {
      message.textContent = error.message || "Login failed.";
    }

    console.error("Login error:", error);

  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = "Login";
    }
  }
}

async function loadUserProfile() {
  const { data, error } = await db
    .from("profiles")
    .select(`
      id,
      username,
      full_name,
      role,
      language,
      active,
      approval_status,
      can_create_employees
    `)
    .eq("id", currentUser.id)
    .single();

  if (error) throw error;

  currentProfile = data;
  currentLanguage = data.language || currentLanguage;

  localStorage.setItem("amba_language", currentLanguage);
}

async function checkExistingSession() {
  try {
    const { data, error } = await db.auth.getSession();

    if (error) throw error;
    if (!data.session) return;

    currentUser = data.session.user;

    await loadUserProfile();

    if (
      !currentProfile ||
      currentProfile.active !== true ||
      currentProfile.approval_status !== "approved"
    ) {
      await logoutUser();
      return;
    }

    await openApplication();

  } catch (error) {
    console.error("Session check:", error);

    await db.auth.signOut();

    currentUser = null;
    currentProfile = null;

    showLogin();
  }
}

async function logoutUser() {
  try {
    await db.auth.signOut();
  } catch (error) {
    console.error(error);
  }

  currentUser = null;
  currentProfile = null;
  cart = [];
  lastReceipt = null;

  showLogin();
}

function showLogin() {
  $("loginScreen")?.classList.remove("hidden");
  $("appScreen")?.classList.add("hidden");

  if ($("loginPassword")) {
    $("loginPassword").value = "";
  }
}

/* ================= APPLICATION START ================= */

async function openApplication() {
  if (
    !currentProfile ||
    currentProfile.active !== true ||
    currentProfile.approval_status !== "approved"
  ) {
    await logoutUser();
    return;
  }

  $("loginScreen")?.classList.add("hidden");
  $("appScreen")?.classList.remove("hidden");

  const name =
    currentProfile.full_name ||
    currentProfile.username ||
    "User";

  $("currentUser").textContent = name;

  $("userRole").textContent =
    currentProfile.role === "owner"
      ? "OWNER"
      : "EMPLOYEE";

  applyRolePermissions();

  currentPage = isOwner() ? "dashboard" : "pos";

  await showPage(currentPage);
}

function applyRolePermissions() {
  const ownerMenus = [
    "dashboardMenu",
    "productsMenu",
    "categoriesMenu",
    "expensesMenu",
    "reportsMenu",
    "auditMenu",
    "settingsMenu"
  ];

  ownerMenus.forEach(id => {
    const element = $(id);

    if (element) {
      element.classList.toggle("hidden", !isOwner());
    }
  });

  // POS and Sales are available to both roles.
  $("posMenu")?.classList.remove("hidden");
  $("salesMenu")?.classList.remove("hidden");

  // Owner and authorized employees can access Employees.
  $("employeesMenu")?.classList.toggle(
    "hidden",
    !canCreateEmployees()
  );
}

/* ================= PAGE NAVIGATION ================= */

async function showPage(page) {
  if (!currentProfile) return;

  const allowedEmployeePages = ["pos", "sales"];

  if (!isOwner()) {
    if (allowedEmployeePages.includes(page)) {
      // Allowed
    } else if (page === "employees" && canCreateEmployees()) {
      // Authorized employee can create accounts
    } else {
      page = "pos";
    }
  }

  currentPage = page;

  document.querySelectorAll(".sidebar-menu button")
    .forEach(button => {
      button.classList.toggle(
        "active",
        button.dataset.page === page
      );
    });

  const titles = {
    dashboard: "Dashboard",
    pos: "POS",
    sales: "Sales History",
    products: "Products",
    categories: "Categories",
    expenses: "Expenses",
    reports: "Reports",
    employees: "Employees",
    audit: "Audit Logs",
    settings: "Settings"
  };

  $("pageTitle").textContent = titles[page] || "අඹ සිසිල";

  $("pageContent").innerHTML =
    '<div class="loading-message">Loading...</div>';

  try {
    switch (page) {
      case "dashboard":
        await renderDashboard();
        break;

      case "pos":
        await renderPOS();
        break;

      case "sales":
        await renderSales();
        break;

      case "products":
        await renderProducts();
        break;

      case "categories":
        await renderCategories();
        break;

      case "expenses":
        await renderExpenses();
        break;

      case "reports":
        await renderReports();
        break;

      case "employees":
        await renderEmployees();
        break;

      case "audit":
        await renderAuditLogs();
        break;

      case "settings":
        renderSettings();
        break;

      default:
        await renderPOS();
    }

  } catch (error) {
    console.error(error);

    $("pageContent").innerHTML =
      `<div class="alert alert-error">
        ${escapeHTML(error.message || "Page loading failed.")}
      </div>`;
  }
}

/* ================= DASHBOARD ================= */

async function renderDashboard() {
  const start = today();

  const { data: sales, error: salesError } = await db
    .from("sales")
    .select("id, receipt_number, total, payment_method, created_at")
    .eq("status", "completed")
    .gte("created_at", start + "T00:00:00")
    .lte("created_at", start + "T23:59:59.999")
    .order("created_at", { ascending: false });

  if (salesError) throw salesError;

  const { count: productCount, error: productError } = await db
    .from("products")
    .select("*", { count: "exact", head: true })
    .eq("active", true);

  if (productError) throw productError;

  const totalSales = (sales || []).reduce(
    (sum, sale) => sum + Number(sale.total), 0
  );

  const cashSales = sales
    .filter(s => s.payment_method === "cash")
    .reduce((sum, s) => sum + Number(s.total), 0);

  const cardSales = sales
    .filter(s => s.payment_method === "card")
    .reduce((sum, s) => sum + Number(s.total), 0);

  $("pageContent").innerHTML = `
    <div class="page-heading">
      <h2>${text("අද විකුණුම් සාරාංශය", "Today's Sales Summary")}</h2>
      <span>${today()}</span>
    </div>

    <div class="stats-grid">

      <div class="stat-card">
        <div class="stat-icon">💰</div>
        <div class="stat-label">Today's Sales</div>
        <div class="stat-value">${money(totalSales)}</div>
      </div>

      <div class="stat-card">
        <div class="stat-icon">🧾</div>
        <div class="stat-label">Completed Orders</div>
        <div class="stat-value">${sales.length}</div>
      </div>

      <div class="stat-card">
        <div class="stat-icon">📦</div>
        <div class="stat-label">Active Products</div>
        <div class="stat-value">${productCount || 0}</div>
      </div>

      <div class="stat-card">
        <div class="stat-icon">💳</div>
        <div class="stat-label">Card Sales</div>
        <div class="stat-value">${money(cardSales)}</div>
      </div>

    </div>

    <div class="dashboard-grid">

      <div class="card">
        <h3 class="card-title">Recent Sales</h3>
        <div class="table-container">
          <table>
            <thead>
              <tr>
                <th>Receipt</th>
                <th>Time</th>
                <th>Payment</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              ${sales.slice(0, 8).map(s => `
                <tr>
                  <td>#${s.receipt_number}</td>
                  <td>${new Date(s.created_at).toLocaleTimeString()}</td>
                  <td>${escapeHTML(s.payment_method)}</td>
                  <td>${money(s.total)}</td>
                </tr>
              `).join("") || `
                <tr><td colspan="4">No sales today.</td></tr>
              `}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <h3 class="card-title">Payment Summary</h3>
        <p>Cash Sales: <strong>${money(cashSales)}</strong></p>
        <br>
        <p>Card Sales: <strong>${money(cardSales)}</strong></p>
        <br>
        <p>Total Sales: <strong>${money(totalSales)}</strong></p>
        <br>
        <button class="btn btn-primary" data-page="sales">
          View Sales History
        </button>
      </div>

    </div>
  `;
}

/* ================= POS ================= */

async function renderPOS() {
  const { data: categories, error: categoryError } = await db
    .from("categories")
    .select("*")
    .eq("active", true)
    .order("name_en");

  if (categoryError) throw categoryError;

  const { data: products, error: productError } = await db
    .from("products")
    .select("*")
    .eq("active", true)
    .order("name_en");

  if (productError) throw productError;

  window.posProducts = products || [];
  window.posCategories = categories || [];

  $("pageContent").innerHTML = `
    <div class="page-heading">
      <h2>Point of Sale</h2>
      <span>${escapeHTML(currentProfile.full_name || "")}</span>
    </div>

    <div class="pos-layout">

      <div>
        <div class="pos-categories">
          <button class="pos-category-btn active"
            data-category="all">All</button>

          ${(categories || []).map(c => `
            <button class="pos-category-btn"
              data-category="${c.id}">
              ${escapeHTML(
                currentLanguage === "si" ? c.name_si : c.name_en
              )}
            </button>
          `).join("")}
        </div>

        <div id="posProducts" class="pos-products">
          ${renderProductCards(products || [])}
        </div>
      </div>

      <div class="card pos-cart">
        <h3 class="card-title">🛒 Current Bill</h3>

        <div id="cartItems"></div>

        <div class="form-field" style="margin-top:15px">
          <label>Discount (Rs.)</label>
          <input
            id="billDiscount"
            type="number"
            min="0"
            step="0.01"
            value="0"
          >
        </div>

        <div class="cart-summary">
          <div class="cart-summary-row">
            <span>Subtotal</span>
            <strong id="cartSubtotal">Rs. 0.00</strong>
          </div>

          <div class="cart-summary-row">
            <span>Discount</span>
            <strong id="cartDiscount">Rs. 0.00</strong>
          </div>

          <div class="cart-summary-row cart-total">
            <span>Total</span>
            <strong id="cartTotal">Rs. 0.00</strong>
          </div>
        </div>

        <div class="pos-payment-options">
          <button class="payment-option active"
            data-payment="cash">💵 Cash</button>

          <button class="payment-option"
            data-payment="card">💳 Card</button>
        </div>

        <!-- CUSTOMER PAYMENT -->

        <div class="form-field" style="margin-top:15px">
          <label>Customer Paid (Rs.)</label>

          <input
            id="customerPaidInput"
            type="number"
            min="0"
            step="0.01"
            value="0"
            placeholder="Enter amount received"
          >
        </div>

        <div class="cart-summary" style="margin-top:10px">

          <div class="cart-summary-row">
            <span>Customer Paid</span>
            <strong id="customerPaidDisplay">Rs. 0.00</strong>
          </div>

          <div class="cart-summary-row">
            <span id="customerBalanceLabel">Still Due</span>
            <strong id="customerBalanceDisplay">Rs. 0.00</strong>
          </div>

        </div>

        <button id="completeSaleButton"
          class="complete-sale-btn">
          COMPLETE SALE
        </button>

        <button id="clearCartButton"
          class="btn btn-secondary"
          style="width:100%;margin-top:10px">
          Clear Bill
        </button>

      </div>
    </div>
  `;

  cart = [];
  customerPaid = 0;
  selectedCategory = "all";
  selectedPaymentMethod = "cash";

  // Customer Paid input
  $("customerPaidInput")?.addEventListener("input", () => {
    customerPaid = Number($("customerPaidInput").value || 0);
    updateCart();
  });

  // Discount input
  $("billDiscount")?.addEventListener("input", updateCart);

  updateCart();
}

/* ================= PRODUCT CARDS ================= */

function renderProductCards(products) {
  if (!products.length) {
    return `<div class="empty-state">No active products found.</div>`;
  }

  return products.map(p => `
    <button class="pos-product"
      data-add-product="${p.id}"
      type="button">

      <h4>${escapeHTML(
        currentLanguage === "si" ? p.name_si : p.name_en
      )}</h4>

      <p>${money(p.selling_price)}</p>

    </button>
  `).join("");
}

/* ================= ADD TO CART ================= */

function addToCart(productId) {
  const product = window.posProducts.find(p => p.id === productId);
  if (!product) return;

  const existing = cart.find(item => item.product_id === productId);

  if (existing) {
    existing.quantity += 1;
  } else {
    cart.push({
      product_id: product.id,
      name_si: product.name_si,
      name_en: product.name_en,
      unit_price: Number(product.selling_price),
      quantity: 1
    });
  }

  updateCart();
}

/* ================= UPDATE CART ================= */

function updateCart() {
  const container = $("cartItems");
  if (!container) return;

  container.innerHTML = cart.length
    ? cart.map(item => `
      <div class="cart-item">

        <div style="flex:1">
          <strong>${escapeHTML(
            currentLanguage === "si" ? item.name_si : item.name_en
          )}</strong>

          <div>${money(item.unit_price)} × ${item.quantity}</div>
        </div>

        <div class="cart-controls">
          <button data-cart-action="minus"
            data-product-id="${item.product_id}">−</button>

          <strong>${item.quantity}</strong>

          <button data-cart-action="plus"
            data-product-id="${item.product_id}">+</button>

          <button data-cart-action="remove"
            data-product-id="${item.product_id}">×</button>
        </div>

      </div>
    `).join("")
    : `<div class="empty-state">Cart is empty.</div>`;

  const subtotal = cart.reduce(
    (sum, item) => sum + item.unit_price * item.quantity, 0
  );

  const discount = Math.max(
    0,
    Number($("billDiscount")?.value || 0)
  );

  const total = Math.max(0, subtotal - discount);

  if ($("cartSubtotal")) {
    $("cartSubtotal").textContent = money(subtotal);
  }

  if ($("cartDiscount")) {
    $("cartDiscount").textContent = money(discount);
  }

  if ($("cartTotal")) {
    $("cartTotal").textContent = money(total);
  }

  const paidInput = $("customerPaidInput");

  if (selectedPaymentMethod === "card") {
    customerPaid = total;

    if (paidInput) {
      paidInput.value = total.toFixed(2);
      paidInput.disabled = true;
    }
  } else {
    if (paidInput) {
      paidInput.disabled = false;
    }

    customerPaid = Number(paidInput?.value || 0);
  }

  const change = Math.max(0, customerPaid - total);
  const due = Math.max(0, total - customerPaid);

  if ($("customerPaidDisplay")) {
    $("customerPaidDisplay").textContent = money(customerPaid);
  }

  if ($("customerBalanceLabel")) {
    $("customerBalanceLabel").textContent =
      customerPaid >= total ? "Change to Give" : "Still Due";
  }

  if ($("customerBalanceDisplay")) {
    $("customerBalanceDisplay").textContent =
      money(customerPaid >= total ? change : due);
  }

  const completeButton = $("completeSaleButton");

  if (completeButton) {
    completeButton.disabled =
      cart.length === 0 ||
      discount > subtotal ||
      (selectedPaymentMethod === "cash" && customerPaid < total);
  }
}

/* ================= CHANGE CART ================= */

function changeCart(productId, action) {
  const item = cart.find(i => i.product_id === productId);
  if (!item) return;

  if (action === "plus") item.quantity += 1;
  if (action === "minus") item.quantity -= 1;

  if (action === "remove" || item.quantity <= 0) {
    cart = cart.filter(i => i.product_id !== productId);
  }

  updateCart();
}

/* ================= PAYMENT METHOD ================= */

function setPaymentMethod(method) {
  selectedPaymentMethod = method;

  document.querySelectorAll(".payment-option").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.payment === method
    );
  });

  updateCart();
}

/* ================= COMPLETE SALE ================= */

async function completeSale() {
  if (!cart.length) {
    notify("Cart එක හිස්.", "error");
    return;
  }

  const subtotal = cart.reduce(
    (sum, item) => sum + item.unit_price * item.quantity, 0
  );

  const discount = Number($("billDiscount")?.value || 0);
  const total = Math.max(0, subtotal - discount);

  if (
    !Number.isFinite(discount) ||
    discount < 0 ||
    discount > subtotal
  ) {
    notify("Discount එක පරීක්ෂා කරන්න.", "error");
    return;
  }

  const paid = selectedPaymentMethod === "card"
    ? total
    : Number($("customerPaidInput")?.value || 0);

  if (!Number.isFinite(paid) || paid < total) {
    notify(
      "Customer දුන් මුදල Bill Total එකට ප්‍රමාණවත් නැහැ.",
      "error"
    );
    return;
  }

  const change = Math.max(0, paid - total);

  const button = $("completeSaleButton");

  button.disabled = true;
  button.textContent = "Processing...";

  try {
    const items = cart.map(item => ({
      product_id: item.product_id,
      quantity: item.quantity
    }));

    const { data, error } = await db.rpc("create_pos_sale_v2", {
      p_items: items,
      p_payment_method: selectedPaymentMethod,
      p_discount: discount,
      p_notes: null,
      p_customer_paid: paid
    });

    if (error) throw error;

    const result = Array.isArray(data) ? data[0] : data;

    if (!result?.sale_id) {
      throw new Error("Sale record එක ලැබුණේ නැහැ.");
    }

    const receiptItems = cart.map(item => ({ ...item }));

    lastReceipt = {
      receipt_number: result.receipt_number,
      sale_id: result.sale_id,
      subtotal: result.subtotal,
      discount: result.discount,
      total: result.total,
      customer_paid: paid,
      change_amount: change,
      payment_method: selectedPaymentMethod,
      employee_name: currentProfile.full_name || currentProfile.username,
      created_at: new Date().toISOString(),
      items: receiptItems
    };

    cart = [];
    customerPaid = 0;

    await showReceipt(lastReceipt);

    notify("Sale completed successfully!");

    await renderPOS();

  } catch (error) {
    showError(error, "Sale එක Save කරන්න බැරි වුණා.");

    if (button) {
      button.disabled = false;
      button.textContent = "COMPLETE SALE";
    }
  }
}

/* ================= RECEIPT PRINT ================= */

async function showReceipt(receipt) {
  const area = $("printArea");

  const paid = Number(receipt.customer_paid ?? receipt.total);
  const change = Number(receipt.change_amount ?? 0);

  area.innerHTML = `
    <div style="max-width:320px;margin:auto;font-family:Arial,sans-serif">

      <div style="text-align:center">
        <h2>අඹ සිසිල</h2>
        <p>Management System</p>
        <p>Receipt</p>
      </div>

      <hr>

      <p>Receipt No: #${escapeHTML(receipt.receipt_number)}</p>
      <p>Date: ${new Date(receipt.created_at).toLocaleString()}</p>
      <p>Cashier: ${escapeHTML(receipt.employee_name)}</p>

      <hr>

      ${receipt.items.map(item => `
        <div style="display:flex;justify-content:space-between;margin:8px 0">
          <span>
            ${escapeHTML(
              currentLanguage === "si" ? item.name_si : item.name_en
            )}
            × ${item.quantity}
          </span>
          <span>${money(item.unit_price * item.quantity)}</span>
        </div>
      `).join("")}

      <hr>

      <p style="display:flex;justify-content:space-between">
        <span>Subtotal</span>
        <strong>${money(receipt.subtotal)}</strong>
      </p>

      <p style="display:flex;justify-content:space-between">
        <span>Discount</span>
        <strong>${money(receipt.discount)}</strong>
      </p>

      <h3 style="display:flex;justify-content:space-between">
        <span>Total</span>
        <span>${money(receipt.total)}</span>
      </h3>

      <hr>

      <p style="display:flex;justify-content:space-between">
        <span>Customer Paid</span>
        <strong>${money(paid)}</strong>
      </p>

      <p style="display:flex;justify-content:space-between">
        <span>Change</span>
        <strong>${money(change)}</strong>
      </p>

      <p>Payment: ${escapeHTML(receipt.payment_method)}</p>

      <hr>

      <p style="text-align:center">Thank You! Come Again.</p>

    </div>
  `;

  const printNow = confirm(
    "Sale එක සාර්ථකයි! Receipt එක Print කරන්නද?"
  );

  if (printNow) window.print();
}

/* ================= SALES HISTORY ================= */

async function renderSales() {
  $("pageContent").innerHTML = `
    <div class="page-heading">
      <h2>Sales History</h2>
    </div>

    <div class="filters">
      <select id="salesDateFilter">
        <option value="today">Today</option>
        <option value="yesterday">Yesterday</option>
        <option value="week">This Week</option>
        <option value="month">This Month</option>
        <option value="all">All Time</option>
        <option value="custom">Custom Range</option>
      </select>

      <input type="date" id="salesFrom" class="hidden">
      <input type="date" id="salesTo" class="hidden">

      <button class="btn btn-primary" id="salesFilterButton">
        Search
      </button>
    </div>

    <div id="salesResults"></div>
  `;

  await loadSales();
}

/* ================= DATE RANGE ================= */

function dateRange(filter, from, to) {
  const now = new Date();

  const start = new Date(now);
  const end = new Date(now);

  start.setHours(0, 0, 0, 0);
  end.setHours(23, 59, 59, 999);

  if (filter === "today") {
    // Today
  }

  else if (filter === "yesterday") {
    start.setDate(start.getDate() - 1);
    end.setDate(end.getDate() - 1);
  }

  else if (filter === "week") {
    const day = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - day);
  }

  else if (filter === "month") {
    start.setDate(1);
  }

  else if (filter === "custom") {
    if (!from || !to) {
      throw new Error("Custom date range එක තෝරන්න.");
    }

    const customStart = new Date(from + "T00:00:00");
    const customEnd = new Date(to + "T23:59:59.999");

    if (
      Number.isNaN(customStart.getTime()) ||
      Number.isNaN(customEnd.getTime()) ||
      customStart > customEnd
    ) {
      throw new Error("Date range එක නිවැරදිව තෝරන්න.");
    }

    return {
      start: customStart.toISOString(),
      end: customEnd.toISOString()
    };
  }

  else {
    return null;
  }

  return {
    start: start.toISOString(),
    end: end.toISOString()
  };
}

/* ================= LOAD SALES ================= */

async function loadSales() {
  const filter = $("salesDateFilter")?.value || "today";

  let range;

  try {
    range = dateRange(
      filter,
      $("salesFrom")?.value,
      $("salesTo")?.value
    );
  } catch (error) {
    notify(error.message, "error");
    return;
  }

  let query = db
    .from("sales")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(500);

  if (range) {
    query = query
      .gte("created_at", range.start)
      .lte("created_at", range.end);
  }

  const { data: sales, error } = await query;

  if (error) {
    notify(error.message, "error");
    return;
  }

  let filteredSales = sales || [];

  if (isOwner()) {
    const employeeFilter = $("salesEmployeeFilter")?.value;

    if (employeeFilter) {
      filteredSales = filteredSales.filter(
        sale => sale.employee_id === employeeFilter
      );
    }
  }

  const results = $("salesResults");

  if (!results) return;

  results.innerHTML = `
    <div class="card">
      <div class="page-heading">
        <h3>
          Completed Sales:
          ${filteredSales.filter(s => s.status === "completed").length}
        </h3>

        <strong>
          ${money(
            filteredSales
              .filter(s => s.status === "completed")
              .reduce((sum, s) => sum + Number(s.total), 0)
          )}
        </strong>
      </div>

      <div class="table-container">
        <table>
          <thead>
            <tr>
              <th>Receipt</th>
              <th>Date</th>
              <th>Employee ID</th>
              <th>Payment</th>
              <th>Status</th>
              <th>Total</th>
              <th>Actions</th>
            </tr>
          </thead>

          <tbody>
            ${filteredSales.map(s => `
              <tr>
                <td>#${s.receipt_number}</td>

                <td>
                  ${new Date(s.created_at).toLocaleString()}
                </td>

                <td>
                  ${escapeHTML(s.employee_id || "-")}
                </td>

                <td>
                  ${escapeHTML(s.payment_method || "-")}
                </td>

                <td>
                  ${escapeHTML(s.status || "-")}
                </td>

                <td>${money(s.total)}</td>

                <td>
                  <button
                    class="btn btn-secondary"
                    data-view-sale="${s.id}">
                    View
                  </button>

                  ${
                    isOwner() && s.status === "completed"
                    ? `
                      <button
                        class="btn btn-danger"
                        data-cancel-sale="${s.id}">
                        Cancel
                      </button>
                    `
                    : ""
                  }
                </td>
              </tr>
            `).join("") || `
              <tr>
                <td colspan="7">No sales found.</td>
              </tr>
            `}
          </tbody>
        </table>
      </div>
    </div>
  `;

  // Handle View and Cancel buttons
  results.onclick = async (event) => {
    const viewButton = event.target.closest("[data-view-sale]");
    const cancelButton = event.target.closest("[data-cancel-sale]");

    if (viewButton) {
      try {
        await viewSale(viewButton.dataset.viewSale);
      } catch (error) {
        notify(error.message, "error");
      }
    }

    if (cancelButton) {
      await cancelSale(cancelButton.dataset.cancelSale);
    }
  };
}

/* ================= CANCEL SALE ================= */

async function cancelSale(saleId) {
  if (!isOwner()) {
    notify("Only Owner can cancel bills.", "error");
    return;
  }

  const confirmed = confirm(
    "මේ Bill එක Cancel කරන්න අවශ්‍යද?\n\nCancel කළ පසු එය Completed Sales වලට එකතු නොවේ."
  );

  if (!confirmed) return;

  const { data, error } = await db
    .from("sales")
    .update({
      status: "cancelled"
    })
    .eq("id", saleId)
    .eq("status", "completed")
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("Cancel sale error:", error);
    notify("Bill එක Cancel කරන්න බැරි වුණා: " + error.message, "error");
    return;
  }

  if (!data) {
    notify("Bill එක වෙනස් වී තිබිය හැකියි. නැවත පරීක්ෂා කරන්න.", "error");
    return;
  }

  notify("Bill එක සාර්ථකව Cancel කළා.", "success");

  await loadSales();
}

/* ================= VIEW SALE ================= */

async function viewSale(saleId) {
  const { data: sale, error } = await db
    .from("sales")
    .select("*")
    .eq("id", saleId)
    .single();

  if (error) throw error;

  const { data: items, error: itemError } = await db
    .from("sale_items")
    .select("*")
    .eq("sale_id", saleId);

  if (itemError) throw itemError;

  lastReceipt = {
    ...sale,
    employee_name: sale.employee_id || "Employee",
    items: (items || []).map(item => ({
      name_si: item.product_name_si,
      name_en: item.product_name_en,
      quantity: item.quantity,
      unit_price: item.unit_price
    }))
  };

  await showReceipt(lastReceipt);

  notify("Receipt loaded. Print කරන්න අවශ්‍ය නම් නැවත Print තෝරන්න.");
}

/* ================= PRODUCTS ================= */

async function renderProducts() {
  if (!isOwner()) return;

  const { data: products, error } = await db
    .from("products")
    .select("*, categories(name_si,name_en)")
    .order("created_at", { ascending: false });

  if (error) throw error;

  const { data: categories, error: categoryError } = await db
    .from("categories")
    .select("*")
    .order("name_en");

  if (categoryError) throw categoryError;

  $("pageContent").innerHTML = `
    <div class="page-heading">
      <h2>Product Management</h2>
      <button class="btn btn-primary" id="addProductButton">
        + Add Product
      </button>
    </div>

    <div id="productFormArea"></div>

    <div class="card">
      <div class="table-container">
        <table>
          <thead>
            <tr>
              <th>Name (SI)</th>
              <th>Name (EN)</th>
              <th>Category</th>
              <th>Price</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>

          <tbody>
            ${(products || []).map(p => `
              <tr>
                <td>${escapeHTML(p.name_si)}</td>
                <td>${escapeHTML(p.name_en)}</td>
                <td>${escapeHTML(
                  currentLanguage === "si"
                    ? p.categories?.name_si
                    : p.categories?.name_en
                )}</td>
                <td>${money(p.selling_price)}</td>
                <td class="${p.active ? "status-active" : "status-inactive"}">
                  ${p.active ? "Active" : "Inactive"}
                </td>
                <td>
                  <button class="btn btn-secondary"
                    data-edit-product="${p.id}">
                    Edit
                  </button>
                  <button class="btn ${p.active ? "btn-danger" : "btn-success"}"
                    data-toggle-product="${p.id}"
                    data-active="${p.active}">
                    ${p.active ? "Deactivate" : "Activate"}
                  </button>
                </td>
              </tr>
            `).join("") || `
              <tr><td colspan="6">No products found.</td></tr>
            `}
          </tbody>
        </table>
      </div>
    </div>
  `;

  window.allProducts = products || [];
  window.allCategories = categories || [];
}

function showProductForm(product = null) {
  const categories = window.allCategories || [];

  $("productFormArea").innerHTML = `
    <div class="card" style="margin-bottom:20px">
      <h3 class="card-title">
        ${product ? "Edit Product" : "Add New Product"}
      </h3>

      <form id="productForm">

        <div class="form-grid">

          <div class="form-field">
            <label>Product Name (Sinhala)</label>
            <input name="name_si" required
              value="${escapeHTML(product?.name_si || "")}">
          </div>

          <div class="form-field">
            <label>Product Name (English)</label>
            <input name="name_en" required
              value="${escapeHTML(product?.name_en || "")}">
          </div>

          <div class="form-field">
            <label>Category</label>
            <select name="category_id">
              <option value="">Select Category</option>
              ${categories.map(c => `
                <option value="${c.id}"
                  ${product?.category_id === c.id ? "selected" : ""}>
                  ${escapeHTML(c.name_en)}
                </option>
              `).join("")}
            </select>
          </div>

          <div class="form-field">
            <label>Selling Price (Rs.)</label>
            <input name="selling_price" type="number"
              min="0" step="0.01" required
              value="${escapeHTML(product?.selling_price ?? "")}">
          </div>

        </div>

        <div class="form-actions">
          <button class="btn btn-primary" type="submit">
            Save Product
          </button>
          <button class="btn btn-secondary"
            type="button" id="cancelProductForm">
            Cancel
          </button>
        </div>

      </form>
    </div>
  `;

  $("productForm").onsubmit = async (event) => {
    event.preventDefault();

    const form = new FormData(event.target);

    const payload = {
      name_si: String(form.get("name_si")).trim(),
      name_en: String(form.get("name_en")).trim(),
      category_id: form.get("category_id") || null,
      selling_price: Number(form.get("selling_price"))
    };

    if (
      !Number.isFinite(payload.selling_price) ||
      payload.selling_price < 0
    ) {
      notify("Price එක නිවැරදිව ඇතුළත් කරන්න.", "error");
      return;
    }

    try {
      let result;

      if (product) {
        result = await db.from("products")
          .update(payload)
          .eq("id", product.id);
      } else {
        result = await db.from("products").insert(payload);
      }

      if (result.error) throw result.error;

      notify("Product saved successfully.");
      await renderProducts();

    } catch (error) {
      showError(error);
    }
  };

  $("cancelProductForm").onclick = () => {
    $("productFormArea").innerHTML = "";
  };
}

async function toggleProduct(productId, active) {
  const { error } = await db
    .from("products")
    .update({ active: !active })
    .eq("id", productId);

  if (error) throw error;

  notify("Product status updated.");
  await renderProducts();
}

/* ================= CATEGORIES ================= */

async function renderCategories() {
  if (!isOwner()) return;

  const { data, error } = await db
    .from("categories")
    .select("*")
    .order("name_en");

  if (error) throw error;

  $("pageContent").innerHTML = `
    <div class="page-heading">
      <h2>Category Management</h2>
    </div>

    <div class="card" style="margin-bottom:20px">
      <h3 class="card-title">Add Category</h3>

      <form id="categoryForm">
        <div class="form-grid">

          <div class="form-field">
            <label>Name (Sinhala)</label>
            <input name="name_si" required>
          </div>

          <div class="form-field">
            <label>Name (English)</label>
            <input name="name_en" required>
          </div>

        </div>

        <button class="btn btn-primary">Save Category</button>
      </form>
    </div>

    <div class="card">
      <div class="table-container">
        <table>
          <thead>
            <tr>
              <th>Sinhala</th>
              <th>English</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>

          <tbody>
            ${(data || []).map(c => `
              <tr>
                <td>${escapeHTML(c.name_si)}</td>
                <td>${escapeHTML(c.name_en)}</td>
                <td>${c.active ? "Active" : "Inactive"}</td>
                <td>
                  <button class="btn btn-secondary"
                    data-toggle-category="${c.id}"
                    data-active="${c.active}">
                    ${c.active ? "Deactivate" : "Activate"}
                  </button>
                </td>
              </tr>
            `).join("") || `
              <tr><td colspan="4">No categories.</td></tr>
            `}
          </tbody>
        </table>
      </div>
    </div>
  `;

  $("categoryForm").onsubmit = async (event) => {
    event.preventDefault();

    const form = new FormData(event.target);

    const { error } = await db.from("categories").insert({
      name_si: String(form.get("name_si")).trim(),
      name_en: String(form.get("name_en")).trim()
    });

    if (error) {
      showError(error);
      return;
    }

    notify("Category added.");
    await renderCategories();
  };
}

async function toggleCategory(id, active) {
  const { error } = await db
    .from("categories")
    .update({ active: !active })
    .eq("id", id);

  if (error) throw error;

  await renderCategories();
  notify("Category updated.");
}

/* ================= EXPENSES ================= */

async function renderExpenses() {
  if (!isOwner()) return;

  const { data: expenses, error } = await db
    .from("expenses")
    .select("*")
    .order("expense_date", { ascending: false })
    .limit(300);

  if (error) throw error;

  const allExpenses = expenses || [];

  const total = allExpenses
    .filter(e => e.status === "completed")
    .reduce((sum, e) => sum + Number(e.amount), 0);

  $("pageContent").innerHTML = `
    <div class="page-heading">
      <h2>Expenses Management</h2>
      <strong>Total: ${money(total)}</strong>
    </div>

    <div class="card" style="margin-bottom:20px">
      <h3 class="card-title">Add Expense</h3>

      <form id="expenseForm">
        <div class="form-grid">

          <div class="form-field">
            <label>Expense Category</label>
            <input name="category" required
              placeholder="Electricity, Rent, Salary...">
          </div>

          <div class="form-field">
            <label>Description</label>
            <input name="description">
          </div>

          <div class="form-field">
            <label>Amount (Rs.)</label>
            <input name="amount" type="number"
              min="0.01" step="0.01" required>
          </div>

          <div class="form-field">
            <label>Payment Method</label>
            <select name="payment_method">
              <option value="cash">Cash</option>
              <option value="card">Card</option>
            </select>
          </div>

          <div class="form-field">
            <label>Date</label>
            <input name="expense_date" type="date"
              value="${today()}" required>
          </div>

        </div>

        <button class="btn btn-primary">Save Expense</button>
      </form>
    </div>

    <div class="card">
      <h3 class="card-title">Expense History</h3>

      <div class="table-container">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Category</th>
              <th>Description</th>
              <th>Payment</th>
              <th>Amount</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>

          <tbody id="expenseTableBody">
            ${allExpenses.map(e => `
              <tr>
                <td>${escapeHTML(e.expense_date)}</td>
                <td>${escapeHTML(e.category)}</td>
                <td>${escapeHTML(e.description || "-")}</td>
                <td>${escapeHTML(e.payment_method)}</td>
                <td>${money(e.amount)}</td>
                <td>
                  ${e.status === "cancelled" ? "Cancelled" : "Completed"}
                </td>
                <td>
                  ${e.status === "completed" ? `
                    <button
                      class="btn btn-secondary"
                      data-cancel-expense="${e.id}">
                      Cancel
                    </button>
                  ` : "-"}
                </td>
              </tr>
            `).join("") || `
              <tr>
                <td colspan="7">No expenses found.</td>
              </tr>
            `}
          </tbody>
        </table>
      </div>
    </div>
  `;

  /* SAVE EXPENSE */

  $("expenseForm").onsubmit = async (event) => {
    event.preventDefault();

    const form = new FormData(event.target);
    const amount = Number(form.get("amount"));

    if (!Number.isFinite(amount) || amount <= 0) {
      notify("Invalid amount.", "error");
      return;
    }

    const { error } = await db.from("expenses").insert({
      category: String(form.get("category")).trim(),
      description: String(form.get("description") || "").trim() || null,
      amount,
      payment_method: form.get("payment_method"),
      expense_date: form.get("expense_date"),
      created_by: currentUser.id
    });

    if (error) {
      showError(error);
      return;
    }

    notify("Expense saved.");
    await renderExpenses();
  };

  /* CANCEL EXPENSE */

  $("expenseTableBody").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-cancel-expense]");

    if (!button) return;

    const expenseId = button.dataset.cancelExpense;

    await cancelExpense(expenseId);
  });
}

/* ================= CANCEL EXPENSE ================= */

async function cancelExpense(expenseId) {
  if (!isOwner()) {
    notify("Only Owner can cancel expenses.", "error");
    return;
  }

  const confirmed = confirm(
    "මෙම Expense එක Cancel කරන්න අවශ්‍යද?"
  );

  if (!confirmed) return;

  const { data, error } = await db
    .from("expenses")
    .update({ status: "cancelled" })
    .eq("id", expenseId)
    .eq("status", "completed")
    .select("id")
    .maybeSingle();

  if (error) {
    showError(error);
    return;
  }

  if (!data) {
    notify("Expense එක වෙනස් වී තිබිය හැකියි. නැවත පරීක්ෂා කරන්න.", "error");
    await renderExpenses();
    return;
  }

  notify("Expense cancelled successfully.");
  await renderExpenses();
}

/* ================= REPORTS ================= */

// Reports data
let reportEmployees = [];
let reportProducts = [];
let reportCurrentData = null;


// Fetch all records using pagination
async function reportFetchAll(queryBuilder) {
  const allRows = [];
  const pageSize = 1000;

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await queryBuilder()
      .range(from, from + pageSize - 1);

    if (error) throw error;

    const rows = data || [];
    allRows.push(...rows);

    if (rows.length < pageSize) break;
  }

  return allRows;
}


// Date helper: convert ISO date to local YYYY-MM-DD
function reportLocalDate(value) {
  const d = new Date(value);

  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}


// Get employee display name
function reportEmployeeName(id) {
  const employee = reportEmployees.find(e => e.id === id);

  if (!employee) return "Unknown";

  return employee.full_name || employee.username || "Employee";
}


// Get product display name
function reportProductName(productId, item = null) {
  const product = reportProducts.find(p => p.id === productId);

  const isEnglish =
    typeof currentLanguage !== "undefined" &&
    currentLanguage === "en";

  if (item) {
    if (isEnglish && item.product_name_en) {
      return item.product_name_en;
    }

    if (!isEnglish && item.product_name_si) {
      return item.product_name_si;
    }
  }

  if (product) {
    if (isEnglish) {
      return product.name_en || product.name_si || "Product";
    }

    return product.name_si || product.name_en || "Product";
  }

  return "Unknown Product";
}


// Render Reports page
async function renderReports() {
  if (!isOwner()) return;

  $("pageContent").innerHTML = `
    <div class="page-heading">
      <h2>Business Reports</h2>
    </div>

    <div class="filters">

      <select id="reportFilter">
        <option value="today">Today</option>
        <option value="yesterday">Yesterday</option>
        <option value="week">This Week</option>
        <option value="month">This Month</option>
        <option value="all">All Time</option>
        <option value="custom">Custom Range</option>
      </select>

      <input
        type="date"
        id="reportFrom"
        class="hidden"
      >

      <input
        type="date"
        id="reportTo"
        class="hidden"
      >

      <select id="reportEmployee">
        <option value="all">All Employees</option>
      </select>

      <select id="reportProduct">
        <option value="all">All Products</option>
      </select>

      <button
        class="btn btn-primary"
        id="reportSearch"
      >
        Generate Report
      </button>

      <button
        class="btn btn-secondary"
        id="reportExcel"
      >
        Download Excel
      </button>

    </div>

    <div id="reportResults">
      Loading reports...
    </div>
  `;

  try {
    // Load employee list
    const employeeResult = await db
      .from("profiles")
      .select("id,full_name,username,role,active,approval_status")
      .eq("role", "employee")
      .eq("active", true)
      .eq("approval_status", "approved")
      .order("full_name");

    if (employeeResult.error) throw employeeResult.error;

    reportEmployees = employeeResult.data || [];

    // Load products (including inactive products for historical reports)
    const productResult = await db
      .from("products")
      .select("id,name_si,name_en,active")
      .order("name_si");

    if (productResult.error) throw productResult.error;

    reportProducts = productResult.data || [];

    // Employee dropdown
    $("reportEmployee").innerHTML = `
      <option value="all">All Employees</option>
      ${reportEmployees.map(e => `
        <option value="${escapeHTML(e.id)}">
          ${escapeHTML(e.full_name || e.username || "Employee")}
        </option>
      `).join("")}
    `;

    // Product dropdown
    $("reportProduct").innerHTML = `
      <option value="all">All Products</option>
      ${reportProducts.map(p => `
        <option value="${escapeHTML(p.id)}">
          ${escapeHTML(
            (typeof currentLanguage !== "undefined" &&
             currentLanguage === "en")
              ? (p.name_en || p.name_si || "Product")
              : (p.name_si || p.name_en || "Product")
          )}
        </option>
      `).join("")}
    `;

    // Custom date visibility
    $("reportFilter").addEventListener("change", () => {
      const custom = $("reportFilter").value === "custom";

      $("reportFrom").classList.toggle("hidden", !custom);
      $("reportTo").classList.toggle("hidden", !custom);
    });

    // Generate report
    $("reportSearch").addEventListener("click", () => {
      loadReport();
    });

    // Download Excel
    $("reportExcel").addEventListener("click", () => {
      exportReportExcel();
    });

    await loadReport();

  } catch (error) {
    console.error("Reports loading error:", error);

    $("reportResults").innerHTML = `
      <div class="card">
        Unable to load reports.
        ${escapeHTML(error.message || "Unknown error")}
      </div>
    `;

    notify("Reports loading failed.", "error");
  }
}


// Load filtered report data
async function loadReport() {
  try {
    const filter = $("reportFilter").value;
    const selectedEmployee = $("reportEmployee").value;
    const selectedProduct = $("reportProduct").value;

    let range;

    try {
      range = dateRange(
        filter,
        $("reportFrom").value,
        $("reportTo").value
      );
    } catch (error) {
      notify(error.message, "error");
      return;
    }

    // Sales query
    const sales = await reportFetchAll(() => {
      let query = db
        .from("sales")
        .select(`
          id,
          receipt_number,
          employee_id,
          subtotal,
          discount,
          total,
          payment_method,
          status,
          created_at
        `)
        .eq("status", "completed")
        .order("created_at", { ascending: false });

      if (range) {
        query = query
          .gte("created_at", range.start)
          .lte("created_at", range.end);
      }

      return query;
    });

    // Expense query
    const expenses = await reportFetchAll(() => {
      let query = db
        .from("expenses")
        .select(`
          id,
          category,
          description,
          amount,
          payment_method,
          created_by,
          expense_date,
          status
        `)
        .eq("status", "completed")
        .order("expense_date", { ascending: false });

      if (range) {
        const startDate = reportLocalDate(range.start);
        const endDate = reportLocalDate(range.end);

        query = query
          .gte("expense_date", startDate)
          .lte("expense_date", endDate);
      }

      return query;
    });

    // Sale items query
    const saleItems = await reportFetchAll(() => {
      let query = db
        .from("sale_items")
        .select(`
          id,
          sale_id,
          product_id,
          product_name_si,
          product_name_en,
          quantity,
          unit_price,
          total_price,
          created_at
        `);

      if (range) {
        query = query
          .gte("created_at", range.start)
          .lte("created_at", range.end);
      }

      if (selectedProduct !== "all") {
        query = query.eq("product_id", selectedProduct);
      }

      return query;
    });

    // Employee filter applies to BOTH sales and expenses
    let filteredSales = sales;
    let filteredExpenses = expenses;

    if (selectedEmployee !== "all") {
      filteredSales = filteredSales.filter(
        s => s.employee_id === selectedEmployee
      );

      filteredExpenses = filteredExpenses.filter(
        e => e.created_by === selectedEmployee
      );
    }

    // Map sale items to sales
    const saleIds = new Set(filteredSales.map(s => s.id));

    let filteredItems = saleItems.filter(
      item => saleIds.has(item.sale_id)
    );

    // Product filter applies ONLY to sales
    if (selectedProduct !== "all") {
      const matchingSaleIds = new Set(
        filteredItems.map(item => item.sale_id)
      );

      filteredSales = filteredSales.filter(
        s => matchingSaleIds.has(s.id)
      );
    }

    // Calculate sales totals
    const salesWithAmounts = filteredSales.map(sale => {
      let saleAmount = Number(sale.total) || 0;
      let selectedItems = [];

      if (selectedProduct !== "all") {
        selectedItems = filteredItems.filter(
          item => item.sale_id === sale.id
        );

        const matchingGross = selectedItems.reduce(
          (sum, item) => sum + Number(item.total_price || 0),
          0
        );

        const subtotal = Number(sale.subtotal) || 0;
        const discount = Number(sale.discount) || 0;

        // Allocate discount proportionally to selected product
        const allocatedDiscount = subtotal > 0
          ? discount * (matchingGross / subtotal)
          : 0;

        saleAmount = Math.max(
          0,
          matchingGross - allocatedDiscount
        );
      }

      return {
        ...sale,
        reportAmount: saleAmount,
        reportItems: selectedItems
      };
    });

    // Sales totals
    const salesTotal = salesWithAmounts.reduce(
      (sum, s) => sum + s.reportAmount,
      0
    );

    // Cancelled expenses are excluded
    const completedExpenses = filteredExpenses.filter(
      e => e.status === "completed"
    );

    const expenseTotal = completedExpenses.reduce(
      (sum, e) => sum + Number(e.amount || 0),
      0
    );

    // Cash and card totals
    const cash = salesWithAmounts
      .filter(s => s.payment_method === "cash")
      .reduce((sum, s) => sum + s.reportAmount, 0);

    const card = salesWithAmounts
      .filter(s => s.payment_method === "card")
      .reduce((sum, s) => sum + s.reportAmount, 0);

    // Product sales breakdown
    const productSummary = {};

    const relevantItems = selectedProduct === "all"
      ? filteredItems
      : filteredItems.filter(
          item => item.product_id === selectedProduct
        );

    relevantItems.forEach(item => {
      const id = item.product_id;

      if (!productSummary[id]) {
        productSummary[id] = {
          product_id: id,
          name: reportProductName(id, item),
          quantity: 0,
          gross: 0,
          discount: 0,
          total: 0
        };
      }

      const sale = filteredSales.find(
        s => s.id === item.sale_id
      );

      const itemGross = Number(item.total_price || 0);
      const subtotal = Number(sale?.subtotal || 0);
      const discount = Number(sale?.discount || 0);

      const itemDiscount = subtotal > 0
        ? discount * (itemGross / subtotal)
        : 0;

      productSummary[id].quantity += Number(item.quantity || 0);
      productSummary[id].gross += itemGross;
      productSummary[id].discount += itemDiscount;
      productSummary[id].total += Math.max(
        0,
        itemGross - itemDiscount
      );
    });

    const productRows = Object.values(productSummary);

    // Save current filtered report for Excel export
    reportCurrentData = {
      sales: salesWithAmounts,
      expenses: completedExpenses,
      items: relevantItems,
      products: productRows,
      salesTotal,
      expenseTotal,
      cash,
      card,
      profit: salesTotal - expenseTotal,
      selectedEmployee,
      selectedProduct,
      filter
    };

    // Render report
    const result = $("reportResults");

    result.innerHTML = `
      <div class="stats-grid">

        <div class="stat-card">
          <div class="stat-label">Total Sales</div>
          <div class="stat-value">${money(salesTotal)}</div>
        </div>

        <div class="stat-card">
          <div class="stat-label">Total Expenses</div>
          <div class="stat-value">${money(expenseTotal)}</div>
        </div>

        <div class="stat-card">
          <div class="stat-label">Sales - Expenses</div>
          <div class="stat-value">
            ${money(salesTotal - expenseTotal)}
          </div>
        </div>

        <div class="stat-card">
          <div class="stat-label">Completed Orders</div>
          <div class="stat-value">${salesWithAmounts.length}</div>
        </div>

      </div>

      <div class="card">
        <h3 class="card-title">Payment Breakdown</h3>

        <p>
          Cash Sales:
          <strong>${money(cash)}</strong>
        </p>

        <br>

        <p>
          Card Sales:
          <strong>${money(card)}</strong>
        </p>

        <br>

        <p>
          Expenses:
          <strong>${money(expenseTotal)}</strong>
        </p>

        <br>

        <p>
          Sales less Expenses:
          <strong>${money(salesTotal - expenseTotal)}</strong>
        </p>

        <br>

        <small>
          Note: This is a basic operating surplus calculation,
          not final accounting profit.
        </small>
      </div>


      <div class="card">
        <h3 class="card-title">Sales Details</h3>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Receipt</th>
                <th>Date</th>
                <th>Employee</th>
                <th>Payment</th>
                <th>Total</th>
              </tr>
            </thead>

            <tbody>
              ${
                salesWithAmounts.length
                  ? salesWithAmounts.map(s => `
                    <tr>
                      <td>#${escapeHTML(s.receipt_number || "-")}</td>
                      <td>${new Date(s.created_at).toLocaleString()}</td>
                      <td>${escapeHTML(reportEmployeeName(s.employee_id))}</td>
                      <td>${escapeHTML(s.payment_method || "-")}</td>
                      <td>${money(s.reportAmount)}</td>
                    </tr>
                  `).join("")
                  : `
                    <tr>
                      <td colspan="5">No sales found.</td>
                    </tr>
                  `
              }
            </tbody>
          </table>
        </div>
      </div>


      <div class="card">
        <h3 class="card-title">Product Sales</h3>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Product</th>
                <th>Quantity</th>
                <th>Sales</th>
              </tr>
            </thead>

            <tbody>
              ${
                productRows.length
                  ? productRows.map(p => `
                    <tr>
                      <td>${escapeHTML(p.name)}</td>
                      <td>${p.quantity}</td>
                      <td>${money(p.total)}</td>
                    </tr>
                  `).join("")
                  : `
                    <tr>
                      <td colspan="3">No product sales found.</td>
                    </tr>
                  `
              }
            </tbody>
          </table>
        </div>
      </div>


      <div class="card">
        <h3 class="card-title">Expense Details</h3>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Employee</th>
                <th>Category</th>
                <th>Description</th>
                <th>Amount</th>
              </tr>
            </thead>

            <tbody>
              ${
                completedExpenses.length
                  ? completedExpenses.map(e => `
                    <tr>
                      <td>${escapeHTML(e.expense_date || "-")}</td>
                      <td>${escapeHTML(reportEmployeeName(e.created_by))}</td>
                      <td>${escapeHTML(e.category || "-")}</td>
                      <td>${escapeHTML(e.description || "-")}</td>
                      <td>${money(e.amount)}</td>
                    </tr>
                  `).join("")
                  : `
                    <tr>
                      <td colspan="5">No expenses found.</td>
                    </tr>
                  `
              }
            </tbody>
          </table>
        </div>
      </div>
    `;

  } catch (error) {
    console.error("Report error:", error);

    notify(
      error.message || "Report generation failed.",
      "error"
    );
  }
}


// Export currently filtered report to Excel
function exportReportExcel() {
  if (!reportCurrentData) {
    notify("Please generate a report first.", "error");
    return;
  }

  if (typeof XLSX === "undefined") {
    notify(
      "Excel library is not loaded. Please add the XLSX script to index.html.",
      "error"
    );
    return;
  }

  try {
    const data = reportCurrentData;

    const employeeLabel = data.selectedEmployee === "all"
      ? "All Employees"
      : reportEmployeeName(data.selectedEmployee);

    const productLabel = data.selectedProduct === "all"
      ? "All Products"
      : reportProductName(data.selectedProduct);

    // Summary sheet
    const summaryRows = [
      ["Business Reports"],
      ["Date Filter", data.filter],
      ["Employee", employeeLabel],
      ["Product", productLabel],
      [],
      ["Description", "Amount"],
      ["Total Sales", data.salesTotal],
      ["Total Expenses", data.expenseTotal],
      ["Sales - Expenses", data.profit],
      ["Cash Sales", data.cash],
      ["Card Sales", data.card],
      ["Completed Orders", data.sales.length]
    ];

    // Sales sheet
    const salesRows = [
      [
        "Receipt Number",
        "Date",
        "Employee",
        "Payment Method",
        "Sales Total"
      ]
    ];

    data.sales.forEach(s => {
      salesRows.push([
        s.receipt_number || "",
        new Date(s.created_at).toLocaleString(),
        reportEmployeeName(s.employee_id),
        s.payment_method || "",
        s.reportAmount
      ]);
    });

    // Product Sales sheet
    const productRows = [
      [
        "Product",
        "Quantity",
        "Gross Sales",
        "Allocated Discount",
        "Net Sales"
      ]
    ];

    data.products.forEach(p => {
      productRows.push([
        p.name,
        p.quantity,
        p.gross,
        p.discount,
        p.total
      ]);
    });

    // Expenses sheet
    const expenseRows = [
      [
        "Date",
        "Employee",
        "Category",
        "Description",
        "Payment Method",
        "Amount"
      ]
    ];

    data.expenses.forEach(e => {
      expenseRows.push([
        e.expense_date || "",
        reportEmployeeName(e.created_by),
        e.category || "",
        e.description || "",
        e.payment_method || "",
        Number(e.amount || 0)
      ]);
    });

    // Create workbook
    const workbook = XLSX.utils.book_new();

    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet(summaryRows),
      "Summary"
    );

    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet(salesRows),
      "Sales"
    );

    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet(productRows),
      "Product Sales"
    );

    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet(expenseRows),
      "Expenses"
    );

    const fileName =
      `Amba_Sisila_Report_${new Date().toISOString().slice(0, 10)}.xlsx`;

    XLSX.writeFile(workbook, fileName);

    notify("Excel report downloaded successfully.", "success");

  } catch (error) {
    console.error("Excel export error:", error);
    notify("Excel export failed.", "error");
  }
}

/* ================= EMPLOYEE MANAGEMENT ================= */

async function renderEmployees() {
  if (!canCreateEmployees()) return;

  const owner = isOwner();

  let employees = [];
  let pendingEmployees = [];

  // Only Owner can read all employee profiles.
  if (owner) {
    const { data, error } = await db
      .from("profiles")
      .select(`
        id,
        username,
        full_name,
        role,
        active,
        approval_status,
        can_create_employees,
        created_at,
        created_by
      `)
      .eq("role", "employee")
      .order("created_at", { ascending: false });

    if (error) throw error;

    employees = data || [];

    pendingEmployees = employees.filter(
      employee => employee.approval_status === "pending"
    );
  }

  $("pageContent").innerHTML = `
    <div class="page-heading">
      <h2>Employee Management</h2>
    </div>

    <div class="card" style="margin-bottom:20px">
      <h3 class="card-title">➕ Create Employee Account</h3>

      <p style="margin-bottom:15px;color:#718078">
        New employee accounts will remain pending until the Owner approves them.
      </p>

      <form id="employeeCreateForm">

        <div class="form-grid">

          <div class="form-field">
            <label>Full Name</label>
            <input
              name="full_name"
              type="text"
              placeholder="Employee full name"
              maxlength="100"
              required
            >
          </div>

          <div class="form-field">
            <label>Username</label>
            <input
              name="username"
              type="text"
              placeholder="Username"
              minlength="3"
              maxlength="30"
              pattern="[A-Za-z0-9.-]+"
              required
            >
          </div>

          <div class="form-field">
            <label>Email Address</label>
            <input
              name="email"
              type="email"
              placeholder="employee@example.com"
              required
            >
          </div>

          <div class="form-field">
            <label>Password</label>
            <input
              name="password"
              type="password"
              minlength="8"
              placeholder="Minimum 8 characters"
              required
            >
          </div>

          <div class="form-field">
            <label>Preferred Language</label>
            <select name="language">
              <option value="si">සිංහල</option>
              <option value="en">English</option>
            </select>
          </div>

        </div>

        <button
          type="submit"
          class="btn btn-primary"
          id="createEmployeeButton"
        >
          Create Employee Account
        </button>

      </form>
    </div>

    ${owner ? `
      <div class="card" style="margin-bottom:20px">
        <div class="page-heading">
          <h3>⏳ Pending Approvals</h3>
          <strong>${pendingEmployees.length} Pending</strong>
        </div>

        <div class="table-container">
          <table>
            <thead>
              <tr>
                <th>Username</th>
                <th>Full Name</th>
                <th>Created</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>
              ${pendingEmployees.map(employee => `
                <tr>
                  <td>${escapeHTML(employee.username)}</td>
                  <td>${escapeHTML(employee.full_name)}</td>
                  <td>
                    ${employee.created_at
                      ? new Date(employee.created_at).toLocaleDateString()
                      : "-"}
                  </td>
                  <td>
                    <button
                      class="btn btn-success"
                      data-approve-employee="${employee.id}"
                    >
                      Approve
                    </button>

                    <button
                      class="btn btn-danger"
                      data-reject-employee="${employee.id}"
                    >
                      Reject
                    </button>
                  </td>
                </tr>
              `).join("") || `
                <tr>
                  <td colspan="4">No pending accounts.</td>
                </tr>
              `}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <h3 class="card-title">👥 All Employee Accounts</h3>

        <div class="table-container">
          <table>
            <thead>
              <tr>
                <th>Username</th>
                <th>Full Name</th>
                <th>Status</th>
                <th>Account Creation Permission</th>
                <th>Created</th>
              </tr>
            </thead>

            <tbody>
              ${employees.map(employee => `
                <tr>
                  <td>${escapeHTML(employee.username || "-")}</td>

                  <td>${escapeHTML(employee.full_name || "-")}</td>

                  <td>
                    ${
                      employee.approval_status === "approved"
                        ? '<span class="status-active">Approved</span>'
                        : employee.approval_status === "pending"
                          ? '<span>Pending</span>'
                          : '<span class="status-inactive">Rejected</span>'
                    }
                  </td>

                  <td>
                    ${
                      employee.approval_status === "approved"
                        ? `
                          <button
                            class="btn ${employee.can_create_employees ? "btn-danger" : "btn-success"}"
                            data-toggle-employee-permission="${employee.id}"
                            data-permission="${employee.can_create_employees === true}"
                          >
                            ${employee.can_create_employees
                              ? "Revoke Permission"
                              : "Grant Permission"}
                          </button>
                        `
                        : "-"
                    }
                  </td>

                  <td>
                    ${employee.created_at
                      ? new Date(employee.created_at).toLocaleDateString()
                      : "-"}
                  </td>
                </tr>
              `).join("") || `
                <tr>
                  <td colspan="5">No employee accounts found.</td>
                </tr>
              `}
            </tbody>
          </table>
        </div>
      </div>
    ` : `
      <div class="alert alert-success">
        ඔබට අලුත් Employee accounts සෑදීමට අවසර ලබා දී ඇත.
        සියලුම accounts Owner විසින් අනුමත කළ යුතුය.
      </div>
    `}
  `;

  const createForm = $("employeeCreateForm");

  createForm.onsubmit = async (event) => {
    event.preventDefault();

    if (!canCreateEmployees()) {
      notify("ඔබට Employee accounts සෑදීමට අවසර නැත.", "error");
      return;
    }

    const form = new FormData(createForm);

    const payload = {
      full_name: String(form.get("full_name") || "").trim(),
      username: String(form.get("username") || "").trim(),
      email: String(form.get("email") || "").trim(),
      password: String(form.get("password") || ""),
      language: String(form.get("language") || "si")
    };

    if (
      !payload.full_name ||
      !payload.username ||
      !payload.email ||
      payload.password.length < 8
    ) {
      notify("සියලු විස්තර නිවැරදිව ඇතුළත් කරන්න.", "error");
      return;
    }

    const button = $("createEmployeeButton");

    button.disabled = true;
    button.textContent = "Creating Account...";

    try {
      const { data, error } = await db.functions.invoke(
        "create-employee",
        {
          body: payload
        }
      );

      if (error) {
        throw new Error(
          data?.error ||
          error.message ||
          "Employee account creation failed."
        );
      }

      if (data?.error) {
        throw new Error(data.error);
      }

      notify(
        "Employee account එක සාර්ථකව සාදා ඇත. Owner අනුමැතිය ලැබෙනතුරු Pending වේ."
      );

      await renderEmployees();

    } catch (error) {
      showError(error, "Employee account එක සෑදීමට නොහැකි වුණා.");

      button.disabled = false;
      button.textContent = "Create Employee Account";
    }
  };
}

/* ================= APPROVE / REJECT EMPLOYEE ================= */

async function updateEmployeeApproval(employeeId, decision) {
  if (!isOwner()) {
    notify("Only Owner can approve or reject accounts.", "error");
    return;
  }

  const actionText =
    decision === "approve" ? "Approve" : "Reject";

  if (!confirm(`මෙම Employee account එක ${actionText} කරන්නද?`)) {
    return;
  }

  try {
    const { data, error } = await db.functions.invoke(
      "approve-employee",
      {
        body: {
          employee_id: employeeId,
          decision
        }
      }
    );

    if (error) {
      throw new Error(
        data?.error ||
        error.message ||
        "Approval operation failed."
      );
    }

    if (data?.error) {
      throw new Error(data.error);
    }

    notify(
      decision === "approve"
        ? "Employee account approved successfully."
        : "Employee account rejected."
    );

    await renderEmployees();

  } catch (error) {
    showError(error, "Account approval operation failed.");
  }
}

/* ================= EMPLOYEE PERMISSIONS ================= */

async function toggleEmployeePermission(employeeId, currentPermission) {
  if (!isOwner()) {
    notify("Only Owner can manage employee permissions.", "error");
    return;
  }

  const newPermission = !currentPermission;

  const message = newPermission
    ? "මෙම Employeeට අලුත් Employee accounts සෑදීමට අවසර දෙන්නද?"
    : "මෙම Employeeගේ account creation permission ඉවත් කරන්නද?";

  if (!confirm(message)) return;

  try {
    const { data, error } = await db.functions.invoke(
      "manage-employee-permission",
      {
        body: {
          employee_id: employeeId,
          can_create_employees: newPermission
        }
      }
    );

    if (error) {
      throw new Error(
        data?.error ||
        error.message ||
        "Permission update failed."
      );
    }

    if (data?.error) {
      throw new Error(data.error);
    }

    notify(
      newPermission
        ? "Employee account creation permission granted."
        : "Employee account creation permission revoked."
    );

    await renderEmployees();

  } catch (error) {
    showError(error, "Permission update failed.");
  }
}

/* ================= AUDIT LOGS ================= */

async function renderAuditLogs() {
  if (!isOwner()) return;

  const { data, error } = await db
    .from("audit_logs")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(200);

  if (error) throw error;

  $("pageContent").innerHTML = `
    <div class="page-heading">
      <h2>Audit Logs</h2>
    </div>

    <div class="card">
      <div class="table-container">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>User ID</th>
              <th>Action</th>
              <th>Table</th>
              <th>Record ID</th>
              <th>Details</th>
            </tr>
          </thead>

          <tbody>
            ${(data || []).map(log => `
              <tr>
                <td>${new Date(log.created_at).toLocaleString()}</td>
                <td>${escapeHTML(log.user_id || "-")}</td>
                <td>${escapeHTML(log.action)}</td>
                <td>${escapeHTML(log.table_name || "-")}</td>
                <td>${escapeHTML(log.record_id || "-")}</td>
                <td>${escapeHTML(JSON.stringify(log.details || {}))}</td>
              </tr>
            `).join("") || `
              <tr><td colspan="6">No audit records found.</td></tr>
            `}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

/* ================= SETTINGS ================= */

function renderSettings() {
  if (!isOwner()) return;

  $("pageContent").innerHTML = `
    <div class="page-heading">
      <h2>Settings</h2>
    </div>

    <div class="card">
      <h3 class="card-title">Language Settings</h3>

      <div class="form-field">
        <label>Application Language</label>

        <select id="languageSetting">
          <option value="si" ${currentLanguage === "si" ? "selected" : ""}>
            සිංහල
          </option>

          <option value="en" ${currentLanguage === "en" ? "selected" : ""}>
            English
          </option>
        </select>
      </div>

      <button class="btn btn-primary" id="saveLanguageButton">
        Save Language
      </button>

      <p style="margin-top:15px;color:#7b8980;font-size:13px">
        Language preference is currently saved in this browser.
      </p>
    </div>
  `;

  $("saveLanguageButton").onclick = () => {
    currentLanguage = $("languageSetting").value;
    localStorage.setItem("amba_language", currentLanguage);
    notify("Language preference saved.");
    showPage(currentPage);
  };
}

/* ================= EVENT HANDLERS ================= */

document.addEventListener("submit", event => {
  if (event.target.id === "loginForm") {
    loginUser(event);
  }
});

document.addEventListener("click", async event => {
  const pageButton = event.target.closest("[data-page]");

  if (pageButton) {
    await showPage(pageButton.dataset.page);
    return;
  }

  const addProduct = event.target.closest("[data-add-product]");

  if (addProduct) {
    addToCart(addProduct.dataset.addProduct);
    return;
  }

  const cartButton = event.target.closest("[data-cart-action]");

  if (cartButton) {
    changeCart(
      cartButton.dataset.productId,
      cartButton.dataset.cartAction
    );
    return;
  }

  const categoryButton = event.target.closest("[data-category]");

  if (categoryButton) {
    selectedCategory = categoryButton.dataset.category;

    document.querySelectorAll(".pos-category-btn")
      .forEach(b => b.classList.toggle("active", b === categoryButton));

    const products = selectedCategory === "all"
      ? window.posProducts
      : window.posProducts.filter(
          p => p.category_id === selectedCategory
        );

    $("posProducts").innerHTML = renderProductCards(products);
    return;
  }

  const paymentButton = event.target.closest("[data-payment]");

  if (paymentButton) {
    setPaymentMethod(paymentButton.dataset.payment);
    return;
  }

  if (event.target.closest("#completeSaleButton")) {
    await completeSale();
    return;
  }

  if (event.target.closest("#clearCartButton")) {
    cart = [];

    if ($("billDiscount")) {
      $("billDiscount").value = "0";
    }

    updateCart();
    return;
  }

  if (event.target.closest("#addProductButton")) {
    showProductForm();
    return;
  }

  const editProduct = event.target.closest("[data-edit-product]");

  if (editProduct) {
    const product = window.allProducts.find(
      p => p.id === editProduct.dataset.editProduct
    );

    if (product) showProductForm(product);
    return;
  }

  const toggleProductButton =
    event.target.closest("[data-toggle-product]");

  if (toggleProductButton) {
    try {
      await toggleProduct(
        toggleProductButton.dataset.toggleProduct,
        toggleProductButton.dataset.active === "true"
      );
    } catch (error) {
      showError(error);
    }

    return;
  }

  const toggleCategoryButton =
    event.target.closest("[data-toggle-category]");

  if (toggleCategoryButton) {
    try {
      await toggleCategory(
        toggleCategoryButton.dataset.toggleCategory,
        toggleCategoryButton.dataset.active === "true"
      );
    } catch (error) {
      showError(error);
    }

    return;
  }

  const viewSaleButton = event.target.closest("[data-view-sale]");

  if (viewSaleButton) {
    try {
      await viewSale(viewSaleButton.dataset.viewSale);
    } catch (error) {
      showError(error);
    }

    return;
  }

  if (event.target.closest("#salesFilterButton")) {
    try {
      await loadSales();
    } catch (error) {
      showError(error);
    }

    return;
  }

  if (event.target.closest("#reportSearch")) {
    try {
      await loadReport();
    } catch (error) {
      showError(error);
    }

    return;
  }

  // Owner: approve pending employee.
  const approveButton =
    event.target.closest("[data-approve-employee]");

  if (approveButton) {
    await updateEmployeeApproval(
      approveButton.dataset.approveEmployee,
      "approve"
    );

    return;
  }

  // Owner: reject pending employee.
  const rejectButton =
    event.target.closest("[data-reject-employee]");

  if (rejectButton) {
    await updateEmployeeApproval(
      rejectButton.dataset.rejectEmployee,
      "reject"
    );

    return;
  }

  // Owner: grant or revoke account creation permission.
  const permissionButton =
    event.target.closest("[data-toggle-employee-permission]");

  if (permissionButton) {
    await toggleEmployeePermission(
      permissionButton.dataset.toggleEmployeePermission,
      permissionButton.dataset.permission === "true"
    );

    return;
  }
});


/* ================= INPUT HANDLERS ================= */

document.addEventListener("input", event => {
  if (event.target.id === "billDiscount") {
    updateCart();
  }
});

document.addEventListener("change", event => {
  if (event.target.id === "salesDateFilter") {
    const custom = event.target.value === "custom";

    $("salesFrom")?.classList.toggle("hidden", !custom);
    $("salesTo")?.classList.toggle("hidden", !custom);
  }

  if (event.target.id === "reportFilter") {
    const custom = event.target.value === "custom";

    $("reportFrom")?.classList.toggle("hidden", !custom);
    $("reportTo")?.classList.toggle("hidden", !custom);
  }
});

/* ================= SIDEBAR / LOGOUT ================= */

const sidebar = $("sidebar");
const sidebarToggle = $("sidebarToggle");

// Close mobile sidebar
function closeMobileSidebar() {
  if (window.innerWidth <= 768) {
    sidebar?.classList.remove("open");
  }
}

// Open / Close sidebar button
sidebarToggle?.addEventListener("click", () => {
  sidebar?.classList.toggle("open");
});

// Close sidebar after selecting a menu item
sidebar?.querySelectorAll("button").forEach(button => {
  button.addEventListener("click", () => {
    closeMobileSidebar();
  });
});

// Close sidebar when clicking outside
document.addEventListener("click", event => {
  if (window.innerWidth > 768) return;

  if (
    sidebar?.classList.contains("open") &&
    !sidebar.contains(event.target) &&
    !sidebarToggle?.contains(event.target)
  ) {
    closeMobileSidebar();
  }
});

// Close mobile sidebar when switching to desktop
window.addEventListener("resize", () => {
  if (window.innerWidth > 768) {
    sidebar?.classList.remove("open");
  }
});

// Logout
$("logoutButton")?.addEventListener("click", logoutUser);

/* ================= AUTH STATE LISTENER ================= */

db.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_OUT") {
    currentUser = null;
    currentProfile = null;
    cart = [];
    lastReceipt = null;

    showLogin();
  }
});

/* ================= INITIALIZE ================= */

async function initializeApp() {
  if (SUPABASE_PUBLISHABLE_KEY.includes("PASTE_YOUR")) {
    console.error("Please add your Supabase Publishable Key.");

    if ($("loginMessage")) {
      $("loginMessage").textContent =
        "Supabase Publishable Key එක app.js එකට ඇතුළත් කරන්න.";
    }

    return;
  }

  await checkExistingSession();
}

initializeApp();
