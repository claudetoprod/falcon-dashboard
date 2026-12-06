const DashboardModel = (() => {
  "use strict";

  const sizes = ["small", "medium", "large"];
  const styleOptions = ["mosaic", "single", "classic"];
  const limits = [5, 10, 15, 20, 30, 50];

  const defaults = {
    showRecent: true,
    showQuick: true,
    showFolders: true,
    showOverview: false,
    showFilenames: true,
    showCounts: true,
    recentLimit: 20,
    recentSize: "medium",
    folderSize: "medium",
    coverStyle: "mosaic",
    featured: ""
  };

  function preferences(input) {
    const saved = input ?? {};
    const prefs = { ...defaults, covers: Object.create(null) };
    for (const [key, value] of Object.entries(defaults)) {
      if (typeof value === "boolean" && typeof saved[key] === "boolean") {
        prefs[key] = saved[key];
      }
    }
    if (limits.includes(saved.recentLimit)) prefs.recentLimit = saved.recentLimit;
    if (sizes.includes(saved.recentSize)) prefs.recentSize = saved.recentSize;
    if (sizes.includes(saved.folderSize)) prefs.folderSize = saved.folderSize;
    if (styleOptions.includes(saved.coverStyle)) prefs.coverStyle = saved.coverStyle;
    if (typeof saved.featured === "string") prefs.featured = saved.featured;
    if (saved.covers && typeof saved.covers === "object") {
      for (const [id, asset] of Object.entries(saved.covers)) {
        if (typeof asset === "string") prefs.covers[id] = asset;
      }
    }
    return prefs;
  }

  function list(values) {
    return Array.isArray(values) ? values : [];
  }

  function flattenFolders(values, kind) {
    const folders = new Map();
    function visit(nodes, parent) {
      for (const node of list(nodes)) {
        if (!node || typeof node.id !== "string" || folders.has(node.id)) continue;
        const folder = {
          id: node.id,
          name: node.name || "Untitled Folder",
          coverId: node.coverId,
          color: node.iconColor,
          kind,
          locked: Boolean(parent?.locked || node.password || node.isLocked || node.locked),
          parent: parent?.id,
          children: [],
          directItems: [],
          items: []
        };
        folders.set(node.id, folder);
        parent?.children.push(folder);
        visit(node.children, folder);
      }
    }
    visit(values, null);
    return folders;
  }

  function compareIds(a, b) {
    // Unicode code point order matches Rust's UTF-8 byte order.
    let index = 0;
    while (index < a.length && index < b.length) {
      const left = a.codePointAt(index);
      const right = b.codePointAt(index);
      if (left !== right) return left - right;
      index += left > 0xffff ? 2 : 1;
    }
    return a.length - b.length;
  }

  function byImport(a, b) {
    const date = item => Number(item.importedAt ?? item.modificationTime ?? item.modifiedAt) || 0;
    return date(b) - date(a) || compareIds(b.id, a.id);
  }

  function snapshot(info, assets) {
    const folders = flattenFolders(info.folders, "folder");
    const smartFolders = flattenFolders(info.smartFolders, "smartFolder");
    const roots = [...folders.values()].filter(folder => !folder.parent);
    const itemById = new Map();
    for (const item of list(assets)) {
      if (item && typeof item.id === "string" && !item.isDeleted && !item.isLocked
        && !list(item.folders).some(id => folders.get(id)?.locked)) {
        itemById.set(item.id, item);
      }
    }
    const items = [...itemById.values()].sort(byImport);

    for (const item of items) {
      const ancestors = new Set();
      for (const id of new Set(list(item.folders))) {
        let folder = folders.get(id);
        folder?.directItems.push(item);
        while (folder && !ancestors.has(folder)) {
          ancestors.add(folder);
          folder.items.push(item);
          folder = folders.get(folder.parent);
        }
      }
    }

    const pins = [];
    const seen = new Set();
    for (const entry of list(info.quickAccess)) {
      const kind = typeof entry === "string" ? "folder" : entry?.type;
      const id = typeof entry === "string" ? entry : entry?.id;
      const folder = kind === "smartFolder" ? smartFolders.get(id)
        : kind === "folder" ? folders.get(id) : null;
      if (folder && !seen.has(folder) && !folder.locked) {
        pins.push(folder);
        seen.add(folder);
      }
    }

    const tags = new Set(items.flatMap(item => list(item.tags)));
    return {
      items,
      itemById,
      folders,
      roots,
      pins,
      stats: {
        assets: items.length,
        folders: [...folders.values()].filter(folder => !folder.locked).length,
        tags: tags.size,
        storageMode: typeof info.storageMode === "string" ? info.storageMode : ""
      }
    };
  }

  function featuredPins(pins, featured) {
    const first = pins.find(folder => folder.id === featured) ?? pins[0];
    return { first, rest: pins.filter(folder => folder !== first) };
  }

  function quickLayout(width, secondary) {
    if (!secondary) return { width, heroHeight: 150, pinHeight: 68, columns: 1, visible: 0, overflow: 1 };
    if (width < 720) {
      return { width, heroHeight: 140, pinHeight: 68, columns: width > 460 ? 2 : 1, visible: secondary, overflow: 1 };
    }
    const heroWidth = Math.min(480, Math.max(320, (width - 16) / 2));
    const columnsFit = Math.max(1, Math.floor((width - heroWidth - 16 + 10) / 250));
    const visible = Math.min(secondary, columnsFit * 2);
    return {
      width: heroWidth,
      heroHeight: 150,
      pinHeight: secondary === 1 ? 150 : 70,
      columns: secondary <= 2 ? 1 : Math.min(columnsFit, Math.ceil(visible / 2)),
      visible,
      overflow: Math.max(1, Math.floor((width + 10) / 250)),
      wide: true
    };
  }

  function selectItem(order, selected, anchor, id, extend, toggle) {
    if (extend) {
      const start = order.indexOf(anchor);
      if (start !== -1) {
        const end = order.indexOf(id);
        const range = order.slice(Math.min(start, end), Math.max(start, end) + 1);
        return { ids: toggle ? [...new Set([...selected, ...range])] : range, anchor };
      }
    }
    const ids = toggle
      ? selected.includes(id) ? selected.filter(item => item !== id) : [...selected, id]
      : [id];
    return { ids, anchor: id };
  }

  function smartItems(matches, itemById) {
    return [...new Set(list(matches).map(match => itemById.get(match?.id)).filter(Boolean))].sort(byImport);
  }

  function canCover(item) {
    return item && !item.noPreview && item.ext?.toLowerCase() !== "txt";
  }

  function coverItems(folder, itemById, style, customId) {
    if (folder.locked) return [];
    const custom = itemById.get(customId);
    if (canCover(custom)) return [custom];
    if (style === "classic") return [];

    const limit = style === "mosaic" ? 4 : 1;
    const covers = new Set();
    const candidates = [folder];
    for (const candidate of candidates) {
      if (candidate.locked) continue;
      const explicit = itemById.get(candidate.coverId);
      if (canCover(explicit)) covers.add(explicit);
      const own = candidate.kind === "smartFolder" ? candidate.items : candidate.directItems;
      for (const item of own) {
        if (covers.size === limit) break;
        if (canCover(item)) covers.add(item);
      }
      if (covers.size === limit) break;
      candidates.push(...candidate.children);
    }
    return [...covers];
  }

  return { preferences, snapshot, featuredPins, quickLayout, selectItem, smartItems, canCover, coverItems };
})();
