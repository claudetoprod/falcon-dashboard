"use strict";

const $ = id => document.getElementById(id);
const host = window.eagle;
const inline = host?.falcon?.inline === true;
const middleEvent = "onauxclick" in window ? "auxclick" : "mouseup";
const number = new Intl.NumberFormat();
const pageSize = 60;
const metadataFields = ["id", "name", "ext", "folders", "tags", "importedAt", "isDeleted", "noPreview"];
const settings = $("settings");
const menu = $("card-menu");
const viewAll = $("recent-view-all");
const togglePins = $("quick-toggle");
const sessionPreferences = new Map();
const thumbnailCache = new Map();
const pendingImages = new WeakMap();
const imageQueue = [];
const instance = {
  path: "",
  revision: 0,
  prefs: DashboardModel.preferences(),
  data: null,
  selected: [],
  anchor: null,
  quickOpen: false,
  browser: null
};
let refreshTimer;
let activeImages = 0;
let menuTarget;
let cancelAssetDrag;
let width = 0;

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function button(className, label, callback) {
  const element = node("button", className, label);
  element.type = "button";
  element.addEventListener("click", callback);
  return element;
}

function icon(name, className = "") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  svg.setAttribute("class", `icon ${className}`);
  svg.setAttribute("aria-hidden", "true");
  use.setAttribute("href", `#icon-${name}`);
  svg.append(use);
  return svg;
}

function countOf(count, unit = "item") {
  return `${number.format(count)} ${unit}${count === 1 ? "" : "s"}`;
}

function headingCount(count) {
  return `(${number.format(count)})`;
}

function notice(message = "") {
  $("notice").textContent = message;
  $("notice").hidden = !message;
}

function readSaved(key) {
  if (sessionPreferences.has(key)) return sessionPreferences.get(key);
  try {
    return JSON.parse(window.localStorage.getItem(key));
  } catch {
    return null;
  }
}

function readPreferences(path) {
  return DashboardModel.preferences({
    ...readSaved(`dashboard.preferences.v1:${path}`),
    ...readSaved("dashboard.display.v2"),
    ...readSaved(`dashboard.library.v2:${path}`)
  });
}

function savePreferences(scope) {
  if (!instance.path) return;
  const { featured, covers, ...display } = instance.prefs;
  const [key, value] = scope === "display"
    ? ["dashboard.display.v2", display]
    : [`dashboard.library.v2:${instance.path}`, { featured, covers }];
  sessionPreferences.set(key, value);
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    notice("Home settings apply to this session.");
  }
}

function changePreferences(scope) {
  notice();
  savePreferences(scope);
  renderDashboard();
}

const imageObserver = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    const image = entry.target;
    imageObserver.unobserve(image);
    const job = pendingImages.get(image);
    pendingImages.delete(image);
    if (job) imageQueue.push(job);
  }
  fillImages();
}, { rootMargin: "160px" });

function fillImages() {
  while (activeImages < 6 && imageQueue.length) {
    const { image, item, revision } = imageQueue.shift();
    if (!image.isConnected || revision !== instance.revision) continue;
    activeImages++;
    loadImage(image, item, revision).finally(() => {
      activeImages--;
      fillImages();
    });
  }
}

async function loadImage(image, item, revision) {
  let url;
  try {
    if (typeof host.item.getThumbnail === "function") {
      if (!thumbnailCache.has(item.id)) {
        if (thumbnailCache.size >= 128) thumbnailCache.delete(thumbnailCache.keys().next().value);
        thumbnailCache.set(item.id, Promise.resolve(host.item.getThumbnail(item.id)).catch(() => null));
      }
      url = await thumbnailCache.get(item.id);
    } else {
      url = item.thumbnailURL;
    }
  } catch {
    return;
  }
  if (revision !== instance.revision || !image.isConnected || typeof url !== "string") return;
  if (/^(file:\/\/|data:image\/(png|jpeg|webp|gif);base64,)/i.test(url)) image.src = url;
}

function thumbnail(item, className) {
  const frame = node("span", className);
  frame.append(node("span", "placeholder", item.ext?.toUpperCase() || "File"));
  const image = node("img");
  image.alt = "";
  image.decoding = "async";
  image.addEventListener("load", () => frame.classList.add("has-image"), { once: true });
  frame.append(image);
  pendingImages.set(image, { image, item, revision: instance.revision });
  imageObserver.observe(image);
  return frame;
}

function replaceCards(container, cards = []) {
  for (const image of container.querySelectorAll("img")) imageObserver.unobserve(image);
  container.replaceChildren(...cards);
}

function clearThumbnails() {
  imageObserver.disconnect();
  imageQueue.length = 0;
  thumbnailCache.clear();
}

function itemSelection() {
  return new Set(instance.selected);
}

function paintSelection() {
  const selected = itemSelection();
  for (const card of document.querySelectorAll(".asset[data-id]")) {
    card.setAttribute("aria-pressed", String(selected.has(card.dataset.id)));
  }
}

function updateSelection(item, event, items) {
  const { ids, anchor } = DashboardModel.selectItem(
    items.map(asset => asset.id), instance.selected, instance.anchor, item.id,
    event.shiftKey, event.metaKey || event.ctrlKey
  );
  setSelection(ids, anchor);
}

function setSelection(ids, anchor, syncHost = true) {
  instance.selected = ids;
  instance.anchor = anchor;
  paintSelection();
  if (syncHost && typeof host.item.select === "function" && (inline || !host.item.getThumbnail)) {
    instance.selectionRequest = Promise.resolve(host.item.select(ids)).catch(() => false);
  }
}

function caption(item) {
  const name = item.name || "Untitled Item";
  if (!item.ext || name.toLowerCase().endsWith(`.${item.ext.toLowerCase()}`)) return name;
  return `${name}.${item.ext}`;
}

function nativeItemAction(method, id, event) {
  if (!inline || !event.isTrusted || typeof host.falcon[method] !== "function") return false;
  const revision = instance.revision;
  function reportUnavailable() {
    if (revision === instance.revision) notice("This item is unavailable.");
  }
  notice();
  try {
    Promise.resolve(host.falcon[method](id, event)).catch(reportUnavailable);
  } catch {
    reportUnavailable();
  }
  return true;
}

function wireAssetDrag(card, id) {
  if (!inline || !["dragStart", "dragMove", "dragEnd", "dragCancel"]
    .every(method => typeof host.falcon[method] === "function")) return;
  const drag = host.falcon;
  let pointer;
  let suppressClick = false;
  card.querySelector("img").draggable = false;

  function send(method, ...args) {
    try {
      Promise.resolve(drag[method](...args)).catch(() => {});
    } catch {
      // The host may close Home during a gesture.
    }
  }

  function finish(event) {
    if (!pointer) return;
    const { pointerId, started } = pointer;
    pointer = null;
    cancelAssetDrag = undefined;
    if (started) {
      if (event?.type === "pointerup") send("dragEnd", event);
      else send("dragCancel");
    }
    if (card.hasPointerCapture(pointerId)) card.releasePointerCapture(pointerId);
  }

  card.addEventListener("pointerdown", event => {
    if (!event.isTrusted || !event.isPrimary || event.button !== 0) return;
    cancelAssetDrag?.();
    pointer = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, started: false };
    cancelAssetDrag = finish;
    suppressClick = false;
    card.setPointerCapture(event.pointerId);
  });
  card.addEventListener("pointermove", event => {
    if (!event.isTrusted || event.pointerId !== pointer?.pointerId) return;
    if (!(event.buttons & 1)) {
      finish();
      return;
    }
    if (!pointer.started) {
      if (Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) <= 6) return;
      pointer.started = true;
      pointer.lastMove = event.timeStamp;
      suppressClick = true;
      closeMenu();
      send("dragStart", instance.selected.includes(id) ? instance.selected : [id], event);
    } else if (event.timeStamp - pointer.lastMove >= 16) {
      pointer.lastMove = event.timeStamp;
      send("dragMove", event);
    }
  });
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
    card.addEventListener(name, event => {
      if (event.isTrusted && event.pointerId === pointer?.pointerId) finish(event);
    });
  }
  function cancelClick(event) {
    if (suppressClick && event.detail > 0) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }
  card.addEventListener("click", cancelClick, { capture: true });
  card.addEventListener("dblclick", cancelClick, { capture: true });
}

function assetCard(item, items, selected) {
  const card = button("asset", undefined, event => {
    if (event.detail <= 1) updateSelection(item, event, items);
    if (event.detail === 0) void openTarget("item", item.id);
  });
  card.dataset.id = item.id;
  card.title = caption(item);
  card.setAttribute("aria-label", card.title);
  card.setAttribute("aria-pressed", String(selected.has(item.id)));
  card.append(thumbnail(item, "asset-image"));
  if (instance.prefs.showFilenames) card.append(node("span", "file-name", card.title));
  card.addEventListener("dblclick", event => {
    if (!nativeItemAction("activateItem", item.id, event)) void openTarget("item", item.id);
  });
  card.addEventListener(middleEvent, event => {
    if (event.button === 1) {
      event.preventDefault();
      if (!nativeItemAction("activateItem", item.id, event)) void openTarget("item", item.id, true);
    }
  });
  card.addEventListener("contextmenu", event => {
    event.preventDefault();
    const native = nativeItemAction("openItemMenu", item.id, event);
    if (!instance.selected.includes(item.id)) setSelection([item.id], item.id, !native);
    if (native) {
      closeMenu();
      return;
    }
    openMenu(event, card, [
      { label: "Open", run: () => openTarget("item", item.id) },
      { label: "Open in New Window", run: () => openTarget("item", item.id, true) }
    ]);
  });
  wireAssetDrag(card, item.id);
  return card;
}

function addFolderColor(target, folder) {
  if (folder.color) target.dataset.color = folder.color;
}

function folderArtwork(folder, style) {
  const items = DashboardModel.coverItems(folder, instance.data.itemById, style, instance.prefs.covers[folder.id]);
  const artwork = node("span", `artwork artwork-${items.length}`);
  artwork.setAttribute("aria-hidden", "true");
  addFolderColor(artwork, folder);
  if (!items.length) artwork.append(folder.locked ? icon("lock", "lock-icon") : icon("folder"));
  for (const item of items) artwork.append(thumbnail(item, "artwork-cell"));
  return artwork;
}

function folderCard(folder, variant) {
  const card = button(`collection ${variant}`, undefined, () => {
    if (folder.kind === "smartFolder") void openSmartFolder(folder, card);
    else void openTarget("folder", folder.id);
  });
  card.title = folder.name;
  card.append(folderArtwork(folder, variant === "folder-card" ? instance.prefs.coverStyle : "single"));
  card.addEventListener("contextmenu", event => void openFolderMenu(event, card, folder));

  const details = node("span", "card-details");
  if (variant === "featured-card") details.append(node("span", "featured-label", "Featured Collection"));
  const name = node("span", "collection-name", folder.name);
  if (variant === "folder-card") {
    const nameLine = node("span", "folder-name-line");
    addFolderColor(nameLine, folder);
    nameLine.append(folder.locked ? icon("lock") : icon("folder"), name);
    details.append(nameLine);
  } else {
    details.append(name);
  }

  if (instance.prefs.showCounts && !folder.matchesUnavailable) {
    const count = countOf(folder.items.length);
    const subfolders = folder.children.filter(child => !child.locked).length;
    const label = variant === "folder-card" && subfolders ? `${count} · ${countOf(subfolders, "subfolder")}` : count;
    details.append(node("span", "collection-meta", label));
  }

  if (variant === "featured-card") {
    details.append(node("span", "open-label", "Open →"));
  } else if (variant === "pin-card") {
    const arrow = node("span", "pin-arrow", "›");
    arrow.setAttribute("aria-hidden", "true");
    card.append(arrow);
  }
  card.append(details);
  return card;
}

function renderRecent() {
  const items = instance.data.items.slice(0, instance.prefs.recentLimit);
  const visible = instance.prefs.showRecent && items.length > 0;
  $("recent").hidden = !visible;
  $("recent-count").textContent = headingCount(items.length);
  const selected = itemSelection();
  replaceCards($("recent-items"), visible ? items.map(item => assetCard(item, items, selected)) : []);
}

function renderQuick() {
  if (!instance.data) return;
  const { first, rest } = DashboardModel.featuredPins(instance.data.pins, instance.prefs.featured);
  const visible = instance.prefs.showQuick && first;
  $("quick").hidden = !visible;
  if (!visible) {
    replaceCards($("featured"));
    replaceCards($("pins"));
    replaceCards($("overflow-pins"));
    return;
  }

  const layout = DashboardModel.quickLayout(width || $("dashboard").clientWidth, rest.length);
  const grid = $("quick-cards");
  grid.dataset.wide = String(Boolean(layout.wide));
  grid.dataset.single = String(rest.length === 0);
  grid.style.setProperty("--hero-width", `${layout.width}px`);
  grid.style.setProperty("--hero-height", `${layout.heroHeight}px`);
  const pins = $("pins");
  pins.hidden = !rest.length;
  pins.style.setProperty("--columns", layout.columns);
  pins.style.setProperty("--pin-height", `${layout.pinHeight}px`);

  const overflow = $("overflow-pins");
  const hasOverflow = rest.length > layout.visible;
  overflow.hidden = !hasOverflow || !instance.quickOpen;
  overflow.style.setProperty("--columns", layout.overflow);
  togglePins.hidden = !hasOverflow;
  togglePins.textContent = overflow.hidden ? "View All →" : "Show less";
  togglePins.setAttribute("aria-expanded", String(!overflow.hidden));
  $("quick-count").textContent = headingCount(rest.length + 1);
  replaceCards($("featured"), [folderCard(first, "featured-card")]);
  replaceCards(pins, rest.slice(0, layout.visible).map(folder => folderCard(folder, "pin-card")));
  replaceCards(overflow, overflow.hidden ? [] : rest.slice(layout.visible).map(folder => folderCard(folder, "pin-card")));
}

function renderFolders() {
  $("folders").hidden = !instance.prefs.showFolders;
  const folders = instance.data.roots;
  $("folders-count").textContent = headingCount(folders.length);
  $("empty-folders").hidden = folders.length > 0;
  replaceCards($("folder-cards"), instance.prefs.showFolders ? folders.map(folder => folderCard(folder, "folder-card")) : []);
}

function renderOverview() {
  $("overview").hidden = !instance.prefs.showOverview;
  if (!instance.prefs.showOverview) return;
  const { assets, folders, tags, storageMode } = instance.data.stats;
  const stats = [["Assets", assets, "image"], ["Folders", folders, "folder"], ["Tags", tags, "tag"]];
  if (storageMode) stats.push(["Storage Mode", storageMode, "copy"]);
  $("statistics").replaceChildren(...stats.map(([label, value, metricIcon]) => {
    const stat = node("div", "stat");
    const amount = node("dd");
    amount.append(icon(metricIcon), typeof value === "number" ? number.format(value) : value);
    stat.append(node("dt", "", label), amount);
    return stat;
  }));
}

function renderDashboard() {
  cancelAssetDrag?.();
  closeMenu();
  const { data, prefs } = instance;
  document.documentElement.dataset.recentSize = prefs.recentSize;
  document.documentElement.dataset.folderSize = prefs.folderSize;
  $("dashboard").hidden = !data || Boolean(instance.browser);
  $("settings-button").disabled = !data;
  if (data) {
    renderRecent();
    renderQuick();
    renderFolders();
    renderOverview();
  }
  renderBrowser();
}

async function openTarget(type, id, newWindow = false) {
  const revision = instance.revision;
  notice();
  try {
    let preview = type === "item" && (newWindow || !inline);
    let opened = preview ? await host.item.open(id, { window: true }) : await host[type].open(id);
    if (revision !== instance.revision) return;
    if (preview && opened === false) {
      preview = false;
      opened = await host.item.open(id);
    }
    if (opened === false) throw new Error("Target unavailable.");
    if (!inline && !preview) await host.app?.show?.();
  } catch {
    if (revision === instance.revision) notice(type === "item" ? "This item is unavailable." : "This folder is unavailable.");
  }
}

async function openLatest() {
  if (typeof host.library.openAll === "function") {
    try {
      if (await host.library.openAll({ orderBy: "importedAt", sortIncrease: true }) !== false) return;
    } catch {
      notice("The library view is unavailable.");
      return;
    }
  }
  openBrowser({
    title: "Recently Imported",
    kind: "recent",
    focus: viewAll,
    items: instance.data.items,
    emptyMessage: "No recently imported items."
  });
}

async function openSmartFolder(folder, focus) {
  if (typeof host.smartFolder?.open === "function") {
    try {
      if (await host.smartFolder.open(folder.id) !== false) return;
    } catch {
      notice("This smart folder is unavailable.");
      return;
    }
  }
  openBrowser({
    folderId: folder.id,
    title: folder.name,
    focus,
    items: folder.items,
    emptyMessage: folder.matchesUnavailable
      ? "This version of Eagle cannot show smart folder results here."
      : "No items match this smart folder."
  });
}

function openBrowser(browser) {
  if (!instance.data) return;
  instance.browser = { ...browser, limit: pageSize, scroll: window.scrollY };
  $("dashboard").hidden = true;
  renderBrowser();
  $("browser-heading").focus();
  window.scrollTo(0, 0);
}

function renderBrowser() {
  const browser = instance.browser;
  $("item-browser").hidden = !browser;
  if (!browser) {
    replaceCards($("browser-items"));
    return;
  }
  $("browser-heading").textContent = browser.title;
  $("browser-count").textContent = headingCount(browser.items.length);
  const selected = itemSelection();
  const cards = browser.items.slice(0, browser.limit)
    .map(item => assetCard(item, browser.items, selected));
  if (!cards.length) cards.push(node("p", "empty", browser.emptyMessage));
  replaceCards($("browser-items"), cards);
  $("more-items").hidden = browser.items.length <= browser.limit;
}

function closeMenu(restoreFocus = false) {
  if (!menuTarget) return;
  menu.hidden = true;
  menuTarget.removeAttribute("aria-expanded");
  if (restoreFocus) menuTarget.focus();
  menuTarget = null;
}

function openMenu(event, target, actions, focus = true) {
  event.preventDefault();
  closeMenu();
  menuTarget = target;
  target.setAttribute("aria-expanded", "true");
  const buttons = actions.map(({ label, disabled, run }) => {
    const entry = button("", label, () => {
      closeMenu(true);
      void run();
    });
    entry.disabled = Boolean(disabled);
    if (disabled) entry.title = "Select one asset first";
    return entry;
  });
  menu.replaceChildren(...buttons);
  const rect = target.getBoundingClientRect();
  menu.hidden = false;
  const x = event.clientX || rect.left;
  const y = event.clientY || rect.bottom;
  menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - menu.offsetWidth - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - menu.offsetHeight - 4))}px`;
  if (focus) menu.querySelector("button:not(:disabled)")?.focus();
}

function setFeatured(id) {
  instance.prefs.featured = id;
  changePreferences("library");
}

function setCover(folder, id) {
  if (id) instance.prefs.covers[folder.id] = id;
  else delete instance.prefs.covers[folder.id];
  changePreferences("library");
}

async function openFolderMenu(event, card, folder) {
  event.preventDefault();
  const revision = instance.revision;
  const actions = [];
  if (instance.data.pins.includes(folder)) {
    if (instance.prefs.featured !== folder.id) actions.push({ label: "Set as Home Hero", run: () => setFeatured(folder.id) });
    if (instance.prefs.featured) actions.push({ label: "Reset Hero to Automatic", run: () => setFeatured("") });
  }
  if (folder.kind === "folder" && !folder.locked) {
    await instance.selectionRequest;
    const selected = instance.selected.length ? instance.selected : await readSelection();
    if (revision !== instance.revision || !card.isConnected) return;
    const item = selected.length === 1 ? instance.data.itemById.get(selected[0]) : null;
    const cover = instance.prefs.covers[folder.id];
    actions.push({ label: cover ? "Change Home Cover" : "Set as Home Cover",
      disabled: !DashboardModel.canCover(item), run: () => setCover(folder, item.id) });
    if (cover) actions.push({ label: "Reset to Automatic Cover", run: () => setCover(folder, "") });
  }
  if (actions.length) openMenu(event, card, actions);
}

function renderSettings() {
  for (const input of settings.querySelectorAll("[name]")) {
    const value = instance.prefs[input.name];
    if (input.type === "checkbox") input.checked = value;
    else input.value = String(value);
  }
  for (const key of ["recentLimit", "recentSize", "showFilenames"]) {
    settings.querySelector(`[name="${key}"]`).disabled = !instance.prefs.showRecent;
  }
  for (const key of ["folderSize", "coverStyle"]) {
    settings.querySelector(`[name="${key}"]`).disabled = !instance.prefs.showFolders;
  }
}

function useLibrary(path) {
  if (path === instance.path) return;
  instance.path = path;
  instance.data = null;
  instance.browser = null;
  instance.prefs = readPreferences(path);
  instance.selected = [];
  instance.anchor = null;
  instance.selectionRequest = undefined;
  instance.quickOpen = false;
  if (settings.open) settings.close();
  for (const id of ["recent-items", "featured", "pins", "overflow-pins", "folder-cards", "statistics"]) {
    replaceCards($(id));
  }
  renderDashboard();
  window.scrollTo(0, 0);
}

async function getPages(get, fields, revision) {
  const limit = 1024;
  const items = [];
  while (revision === instance.revision) {
    const page = await get({ fields, offset: items.length, limit });
    if (page.length > limit) throw new Error("Item query did not honor its page size.");
    items.push(...page);
    if (page.length < limit) break;
  }
  return items;
}

function getLibraryItems(revision) {
  if (typeof host.item.getThumbnail === "function" && typeof host.item.get === "function") {
    return getPages(options => host.item.get(options), metadataFields, revision);
  }
  return host.item.getAll();
}

async function getSmartMatches(folder, data, revision) {
  try {
    const smart = await host.smartFolder?.getById?.(folder.id);
    if (!smart?.getItems) throw new Error("Smart folder queries unavailable.");
    const fields = ["id"];
    const matches = typeof host.item.getThumbnail === "function"
      ? await getPages(options => smart.getItems(options), fields, revision)
      : await smart.getItems({ fields });
    folder.items = DashboardModel.smartItems(matches, data.itemById);
  } catch {
    folder.matchesUnavailable = true;
  }
}

async function readSelection() {
  try {
    return (await host.item.getSelected?.())?.map(item => item.id) ?? [];
  } catch {
    return [];
  }
}

async function refresh() {
  if (!host) return notice("Open this plugin from Eagle or Falcon.");
  const revision = ++instance.revision;
  clearThumbnails();
  const path = host.library.path || "";
  useLibrary(path);
  if (!path) {
    notice("Open a library to use Home.");
    return;
  }
  if (!instance.data) notice("Loading library…");

  try {
    const [info, items, selected] = await Promise.all([host.library.info(), getLibraryItems(revision), readSelection()]);
    if (revision !== instance.revision || host.library.path !== path) return;
    if (!info || (info.path && info.path !== path)) throw new Error("Library unavailable.");
    const data = DashboardModel.snapshot(info, items);
    const smartPins = data.pins.filter(folder => folder.kind === "smartFolder");
    const smartBatchSize = 4;
    for (let start = 0; start < smartPins.length && revision === instance.revision; start += smartBatchSize) {
      await Promise.all(smartPins.slice(start, start + smartBatchSize)
        .map(folder => getSmartMatches(folder, data, revision)));
    }
    if (revision !== instance.revision || host.library.path !== path) return;
    instance.data = data;
    instance.selected = selected.filter(id => data.itemById.has(id));
    if (instance.browser?.kind === "recent") {
      instance.browser.items = data.items;
    } else if (instance.browser) {
      const folder = data.pins.find(pin => pin.id === instance.browser.folderId && pin.kind === "smartFolder");
      if (folder) {
        instance.browser.items = folder.items;
        instance.browser.title = folder.name;
      } else {
        instance.browser = null;
      }
    }
    notice();
    renderDashboard();
    if (settings.open) renderSettings();
  } catch {
    if (revision !== instance.revision) return;
    instance.data = null;
    instance.browser = null;
    notice("Could not read this library. Reopen Home to try again.");
    renderDashboard();
  }
}

function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(refresh, 35);
}

function theme(value) {
  const name = value?.toLowerCase();
  const chosen = name === "auto" ? (window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "gray") : name;
  if (["dark", "light", "lightgray", "gray", "blue", "purple"].includes(chosen)) {
    document.documentElement.dataset.falconTheme = chosen;
  }
}

$("settings-button").addEventListener("click", () => {
  renderSettings();
  settings.showModal();
});
settings.addEventListener("change", event => {
  const field = event.target;
  if (!Object.hasOwn(instance.prefs, field.name) || !field.name) return;
  instance.prefs[field.name] = field.type === "checkbox" ? field.checked
    : field.name === "recentLimit" ? Number(field.value) : field.value;
  changePreferences("display");
  renderSettings();
});
viewAll.addEventListener("click", () => void openLatest());
togglePins.addEventListener("click", () => {
  instance.quickOpen = !instance.quickOpen;
  renderQuick();
});
$("back").addEventListener("click", () => {
  const { focus, scroll } = instance.browser;
  instance.browser = null;
  $("dashboard").hidden = false;
  renderBrowser();
  focus?.focus({ preventScroll: true });
  window.scrollTo(0, scroll);
});
$("more-items").addEventListener("click", () => {
  instance.browser.limit += pageSize;
  renderBrowser();
});
document.addEventListener("pointerdown", event => {
  if (!menu.contains(event.target)) closeMenu();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    cancelAssetDrag?.();
    if (menuTarget) closeMenu(true);
  }
  if ((event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey))
    && event.target.matches?.(".collection, .asset")) {
    event.preventDefault();
    event.target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  }
});
window.addEventListener("resize", () => closeMenu());
window.addEventListener("wheel", () => closeMenu(), { passive: true });
new ResizeObserver(entries => {
  const measured = Math.floor(entries[0].contentRect.width);
  if (measured && measured !== width) {
    width = measured;
    requestAnimationFrame(() => { if (!instance.browser) renderQuick(); });
  }
}).observe($("dashboard"));
host?.onPluginCreate?.(scheduleRefresh);
host?.onPluginRun?.(scheduleRefresh);
host?.onPluginShow?.(scheduleRefresh);
host?.onLibraryChanged?.(path => {
  instance.revision++;
  clearThumbnails();
  useLibrary(path || "");
  scheduleRefresh();
});
theme(host?.app?.theme);
host?.onThemeChanged?.(theme);
scheduleRefresh();
