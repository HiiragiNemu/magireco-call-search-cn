/* V7 local story search: responsive results, reader-grounded titles and character names. */
(function (global) {
  'use strict';

  const Tools = global.MagiToolsV7;
  if (!Tools?.loadLocalizationV7) return;
  const RouteBridge = global.MagirecoStoryRouteBridge || null;

  const MANIFEST_URL = './data/story-v6/manifest.json';
  const VARIANT_URL = './data/story-v6/variant-map.json';
  const MEMORIA_WIKI_LINKS_URL = './data/story-v6/memoria-wiki-links-v1.json';
  const STORAGE_KEY = 'magireco-story-search-v7';
  // Keep every match in memory, but bound the live DOM to a single page.
  const RESULTS_PAGE_SIZE = 100;
  const RENDER_BUDGET_MS = 8;
  const nodes = {};
  const categoryCache = new Map();
  let catalog = [];
  let manifest = null;
  let memoriaWikiLinksPromise = null;
  let localization = null;
  let variantFamilies = new Map();
  let routeReady = Promise.resolve(null);
  let attributeController = null;
  let searchSerial = 0;
  let renderSerial = 0;

  function cacheNodes() {
    for (const id of [
      'storyTypeOptions', 'storySelectAll', 'storyClearTypes', 'storySpoiler', 'storyVariants',
      'storyKeyword', 'storyCharacterFilter', 'storySelectedSummary', 'storyClearCharacters',
      'storyCharacterCount', 'storyCharacterGrid', 'storySearchButton', 'storyResetButton',
      'storyStatus', 'storyResults', 'storyResultsBody'
    ]) nodes[id] = document.getElementById(id);
  }

  function categoryMeta(key) {
    return manifest?.categories?.find((entry) => entry.key === key) || null;
  }

  function categoryLabel(key) {
    return localization?.categoryLabels?.[key] || categoryMeta(key)?.label || Tools.storyLabel(key);
  }

  function orderedCategories() {
    const byKey = new Map(manifest.categories.map((entry) => [entry.key, entry]));
    const result = [];
    for (const key of localization.categoryOrder || []) {
      if (byKey.has(key)) {
        result.push(byKey.get(key));
        byKey.delete(key);
      }
    }
    result.push(...byKey.values());
    return result;
  }

  function renderStoryTypes() {
    nodes.storyTypeOptions.replaceChildren();
    for (const entry of orderedCategories()) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.name = 'storyType';
      input.value = entry.key;
      input.checked = true;
      const count = entry.count + (entry.searchAdditions?.entries?.length || 0);
      label.title = `${entry.key} · ${count.toLocaleString()} 条`;
      label.append(input, document.createTextNode(`${categoryLabel(entry.key)}（${count.toLocaleString()}）`));
      nodes.storyTypeOptions.appendChild(label);
    }
  }

  function visibleCards() {
    return [...nodes.storyCharacterGrid.querySelectorAll('.suite-character-card')].filter((card) => !card.hidden);
  }

  function updateCharacterCount() {
    const cards = [...nodes.storyCharacterGrid.querySelectorAll('.suite-character-card')];
    const selected = cards.filter((card) => card.getAttribute('aria-pressed') === 'true').length;
    const visible = cards.filter((card) => !card.hidden).length;
    Tools.setStatus(nodes.storyCharacterCount, `显示 ${visible}/${cards.length} 名；已选 ${selected} 名。`);
  }

  function updateSelectedSummary() {
    const selected = Tools.selectedEntries(nodes.storyCharacterGrid, catalog);
    nodes.storySelectedSummary.replaceChildren();
    if (!selected.length) {
      nodes.storySelectedSummary.textContent = '尚未选择角色';
    } else {
      for (const entry of selected) {
        const chip = document.createElement('span');
        chip.className = 'suite-chip';
        chip.textContent = entry.zh;
        chip.title = entry.jp;
        nodes.storySelectedSummary.appendChild(chip);
      }
    }
    updateCharacterCount();
    saveState();
  }

  function renderCharacters() {
    nodes.storyCharacterGrid.replaceChildren();
    for (const entry of catalog) {
      const card = Tools.createCharacterCard(entry);
      card.addEventListener('click', () => {
        Tools.toggleCharacterCard(card);
        updateSelectedSummary();
      });
      nodes.storyCharacterGrid.appendChild(card);
    }
    const characterPanel = nodes.storyCharacterGrid.closest('.suite-panel');
    const filterField = nodes.storyCharacterFilter.closest('.suite-field');
    const anchor = document.createElement('div');
    anchor.id = 'storyAttributeFilterV7';
    (filterField?.parentElement || characterPanel).appendChild(anchor);
    attributeController = Tools.installAttributeFilterV7({
      grid: nodes.storyCharacterGrid,
      catalog,
      anchor,
      textInput: nodes.storyCharacterFilter,
      prefix: 'story'
    });
    nodes.storyCharacterGrid.addEventListener('suite-v7-filtered', updateCharacterCount);
    updateSelectedSummary();
  }

  function selectedTypes() {
    return [...nodes.storyTypeOptions.querySelectorAll('input[name="storyType"]:checked')].map((input) => input.value);
  }

  function selectedLogic() {
    return document.querySelector('input[name="storyLogic"]:checked')?.value || 'AND';
  }

  function saveState() {
    if (!catalog.length || !manifest) return;
    const selectedAttributes = [...document.querySelectorAll('#storyAttributeFilterV7 input[data-attribute-v7]:checked')]
      .map((input) => input.value);
    const state = {
      types: selectedTypes(),
      logic: selectedLogic(),
      spoiler: nodes.storySpoiler.checked,
      variants: nodes.storyVariants.checked,
      selected: Tools.selectedEntries(nodes.storyCharacterGrid, catalog).map((entry) => entry.jp),
      filter: nodes.storyCharacterFilter.value,
      keyword: nodes.storyKeyword.value,
      attributes: selectedAttributes,
      attributeLogic: document.querySelector('input[name="story-attribute-logic"]:checked')?.value || 'AND'
    };
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* optional */ }
  }

  function restoreState() {
    let state = null;
    try { state = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch { state = null; }
    if (!state || typeof state !== 'object') return;
    const types = new Set(Array.isArray(state.types) ? state.types : manifest.categories.map((entry) => entry.key));
    for (const input of nodes.storyTypeOptions.querySelectorAll('input[name="storyType"]')) input.checked = types.has(input.value);
    const logic = document.querySelector(`input[name="storyLogic"][value="${CSS.escape(state.logic || 'AND')}"]`);
    if (logic) logic.checked = true;
    nodes.storySpoiler.checked = Boolean(state.spoiler);
    nodes.storyVariants.checked = state.variants !== false;
    nodes.storyCharacterFilter.value = String(state.filter || '');
    nodes.storyKeyword.value = String(state.keyword || '');
    const selected = new Set(Array.isArray(state.selected) ? state.selected : []);
    for (const card of nodes.storyCharacterGrid.querySelectorAll('.suite-character-card')) {
      card.setAttribute('aria-pressed', String(selected.has(card.dataset.jp)));
    }
    const attrSet = new Set(Array.isArray(state.attributes) ? state.attributes : []);
    for (const input of document.querySelectorAll('#storyAttributeFilterV7 input[data-attribute-v7]')) input.checked = attrSet.has(input.value);
    const attrLogic = document.querySelector(`input[name="story-attribute-logic"][value="${CSS.escape(state.attributeLogic || 'AND')}"]`);
    if (attrLogic) attrLogic.checked = true;
    attributeController?.apply();
    updateSelectedSummary();
  }

  function resetAll() {
    // Invalidate both pending searches and page renders before clearing the UI.
    searchSerial += 1;
    renderSerial += 1;
    nodes.storySearchButton.disabled = false;
    nodes.storyResultsBody.removeAttribute('aria-busy');
    delete nodes.storyResultsBody.dataset.resultTotal;
    delete nodes.storyResultsBody.dataset.resultPage;
    for (const input of nodes.storyTypeOptions.querySelectorAll('input[name="storyType"]')) input.checked = true;
    const and = document.querySelector('input[name="storyLogic"][value="AND"]');
    if (and) and.checked = true;
    nodes.storySpoiler.checked = false;
    nodes.storyVariants.checked = true;
    nodes.storyKeyword.value = '';
    nodes.storyCharacterFilter.value = '';
    for (const card of nodes.storyCharacterGrid.querySelectorAll('.suite-character-card')) card.setAttribute('aria-pressed', 'false');
    attributeController?.reset();
    updateSelectedSummary();
    Tools.setStatus(nodes.storyStatus, '已重置。');
    nodes.storyResultsBody.innerHTML = '<div class="suite-notice">尚未执行搜索。</div>';
  }

  function textFromMarkup(value) {
    // Template contents are inert: extracting text must not load images or
    // execute event attributes from a future upstream/imported text value.
    const temp = document.createElement('template');
    temp.innerHTML = String(value ?? '').replace(/<BR\s*\/?>/gi, '\n');
    return (temp.content.textContent || '').replace(/\n+/g, ' ').trim();
  }

  function normalized(value) {
    return String(value || '').normalize('NFKC').toLocaleLowerCase('ja-JP').replace(/\s+/g, ' ').trim();
  }

  function genericBaseName(value) {
    return String(value || '').normalize('NFKC')
      .replace(/[（(][^）)]*(?:ver|Ver|VER|衣装|水着|晴着|浴衣|クリスマス|ハロウィン|scene0|アニメ)[^）)]*[）)]$/u, '')
      .replace(/\s+/g, '').trim();
  }

  function buildFamilies(selected, includeVariants) {
    const catalogNames = catalog.map((entry) => entry.jp);
    return selected.map((entry) => {
      const names = new Set([entry.jp]);
      if (includeVariants) {
        for (const variant of variantFamilies.get(entry.jp) || []) names.add(variant);
        const base = genericBaseName(entry.jp);
        for (const candidate of catalogNames) {
          if (genericBaseName(candidate) === base || candidate.startsWith(`${entry.jp}(`) || candidate.startsWith(`${entry.jp}（`)) names.add(candidate);
        }
      }
      return { entry, names, base: genericBaseName(entry.jp) };
    });
  }

  function familyMatchesName(family, castName, includeVariants) {
    const raw = String(castName || '').normalize('NFKC').trim();
    if (family.names.has(raw)) return true;
    if (!includeVariants) return false;
    if (raw.startsWith(`${family.entry.jp}(`) || raw.startsWith(`${family.entry.jp}（`)) return true;
    return genericBaseName(raw) === family.base;
  }

  function rowMatches(row, families, logic, includeVariants, keywordTerms, addition) {
    const cast = Array.isArray(row?.[1]) ? row[1] : [];
    const hits = families.map((family) => cast.some((name) => familyMatchesName(family, name, includeVariants)));
    let characterMatch = true;
    if (families.length) {
      if (logic === 'OR') characterMatch = hits.some(Boolean);
      else if (logic === 'EXCLUSIVE') characterMatch = hits.filter(Boolean).length === 1;
      else if (logic === 'ONLY') {
        characterMatch = hits.every(Boolean)
          && cast.every((name) => families.some((family) => familyMatchesName(family, name, includeVariants)));
      } else characterMatch = hits.every(Boolean);
    }
    if (!characterMatch) return false;
    if (!keywordTerms.length) return true;
    const haystack = normalized(`${textFromMarkup(row?.[0])} ${textFromMarkup(row?.[2])} ${addition?.caption || ''} ${addition?.summaryZh || ''}`);
    return keywordTerms.every((term) => haystack.includes(term));
  }

  function loadMemoriaWikiLinks() {
    if (!memoriaWikiLinksPromise) {
      memoriaWikiLinksPromise = Tools.fetchJson(MEMORIA_WIKI_LINKS_URL, { cache: 'force-cache' }, 30000)
        .then((data) => {
          if (!data || data.count !== 1038 || !data.links || typeof data.links !== 'object') {
            throw new Error('记忆结晶官方链接清单无效。');
          }
          return data.links;
        })
        .catch((error) => {
          console.warn('记忆结晶官方链接清单不可用，保留原始来源链接。', error);
          return null;
        });
    }
    return memoriaWikiLinksPromise;
  }

  async function loadCategory(key) {
    if (!categoryCache.has(key)) {
      const meta = categoryMeta(key);
      if (!meta) throw new Error(`故事分类不存在：${key}`);
      categoryCache.set(key, Promise.all([
        Tools.fetchJson(`./data/story-v6/${meta.file}`, { cache: 'force-cache' }, 45000),
        key === 'メモリア' ? loadMemoriaWikiLinks() : Promise.resolve(null)
      ]).then(([data, memoriaLinks]) => {
        if (!data || data.key !== key || !Array.isArray(data.rows) || data.rows.length !== meta.count) throw new Error(`${key} 数据无效或不完整。`);
        const baseline = data.rows.map((row, rowIndex) => ({
          row,
          rowIndex,
          sourceHref: key === 'メモリア' ? memoriaLinks?.[String(rowIndex)]?.url || null : null
        }));
        // Supplemental source rows have their own identity, never an old AIO row number.
        return baseline.concat((meta.searchAdditions?.entries || []).map(addition => ({
          row: addition.row, addition
        })));
      }).catch((error) => {
        categoryCache.delete(key);
        throw error;
      }));
    }
    return categoryCache.get(key);
  }

  function confirmedChapter(scenario) {
    // Preserve the actual script suffix; even neighboring chapters can reuse episode numbers.
    const match = typeof scenario === 'string' && /^(\d+)-(\d+)(?:_[a-zA-Z0-9]+)?$/.exec(scenario);
    if (!match) return null;
    const storyId = match[1], anchor = `sec-${scenario}-${match[2]}`;
    const reader = new URL(`reader/${storyId}`, RouteBridge?.readerBase?.() || 'https://magireader.pages.dev/');
    reader.searchParams.set('section', anchor);
    reader.hash = anchor;
    const adv = new URL('https://magiaexedralive2dviewer.pages.dev/');
    adv.search = new URLSearchParams({bridge:'1', advRenderer:'pixi-v2', story:storyId, section:scenario, readerVersion:'latest'}).toString();
    return { storyId, reader:reader.href, adv:adv.href };
  }

  function localizeTitle(storyType, raw) {
    const title = textFromMarkup(raw);
    const exact = localization.titleByCategoryV10?.[storyType]?.[title]
      || localization.titleExact?.[title];
    if (exact) return { display: exact, original: exact === title ? '' : title, translated: exact !== title };
    const prefix = (localization.titlePrefixes || []).find((item) => title === item.jp || title.startsWith(`${item.jp} `));
    if (prefix) {
      const suffix = title.slice(prefix.jp.length).trim();
      const display = `${prefix.zh}${suffix ? ` ${translateSafeSuffix(suffix)}` : ''}`;
      return { display, original: display === title ? '' : title, translated: display !== title };
    }
    return { display: title || '未命名故事', original: '', translated: false };
  }

  function translateSafeSuffix(suffix) {
    if (suffix === 'エンディング') return '结尾';
    if (suffix === 'プロローグ') return '序章';
    if (suffix === 'エピローグ') return '尾声';
    if (suffix === '序') return '序';
    const episode = suffix.match(/^(\d+)話$/u);
    if (episode) return `第${episode[1]}话`;
    const exact = localization.characters?.[suffix] || localization.charactersNormalized?.[suffix.normalize('NFKC').replace(/[\s　]+/g, '').replace('・', '·')];
    return exact?.zh || suffix;
  }

  function storyLink(storyType, row, displayTitle, originalTitle, canonicalSource) {
    const canonical = String(canonicalSource || '').trim();
    if (canonical) return canonical;
    const source = String(row?.[3] || '').trim();
    if (/^https?:\/\//i.test(source)) return source;
    if (/^[A-Za-z0-9_-]{11}(?:[?&].*)?$/.test(source)) return `https://www.youtube.com/watch?v=${source}`;
    if (source.startsWith('/')) return `https://wiki.puella-magi.net${source}`;
    const query = originalTitle || displayTitle;
    return `https://www.google.com/search?q=${encodeURIComponent(`魔法纪录 ${query}`)}`;
  }

  async function renderCast(cast) {
    const host = document.createElement('div');
    host.className = 'story-cast-v7';
    const seen = new Set();
    for (const rawName of Array.isArray(cast) ? cast : []) {
      const raw = String(rawName || '').trim();
      if (!raw) continue;
      const resolved = await Tools.resolveCharacterV7(raw);
      const key = `${resolved.zh}|${resolved.image || ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const chip = Tools.createCastChipV7(resolved);
      host.appendChild(chip);
    }
    if (!host.childElementCount) host.textContent = '—';
    return host;
  }

  function routeAnchor(label, href, className, title) {
    const anchor = document.createElement('a');
    anchor.className = `story-route-link-v1 ${className}`;
    anchor.href = href;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.textContent = label;
    anchor.title = title;
    return anchor;
  }

  function routeStatusBadge(status) {
    if (!status?.label) return null;
    const badge = document.createElement('span');
    badge.className = `story-route-status-v1 ${status.code || ''}`;
    badge.textContent = status.label;
    return badge;
  }

  function routePrecisionBadge(precision) {
    if (precision !== 'story-parent') return null;
    const badge = document.createElement('span');
    badge.className = 'story-route-precision-v1 story-parent';
    badge.textContent = '剧情上级';
    badge.title = '此记录缺少可证明的独立子章节边界，链接打开已审定的包含剧情或首个可读章节';
    return badge;
  }

  function appendRouteTarget(actions, route, label) {
    const group = document.createElement('span');
    group.className = 'story-route-variant-v1';
    if (label) {
      const edition = document.createElement('strong');
      edition.className = `story-route-edition-v1 ${route.edition || ''}`;
      edition.textContent = label;
      group.appendChild(edition);
    }
    group.appendChild(routeAnchor(
      'Reader',
      route.reader,
      'reader',
      `在 Reader 打开${label ? `${label} ` : ''}剧情 ${route.storyId}`
    ));
    if (route.adv) {
      group.appendChild(routeAnchor(
        'ADV',
        route.adv,
        'adv',
        `在 ADV 播放${label ? `${label} ` : ''}剧情章节`
      ));
    }
    const precision = routePrecisionBadge(route.precision);
    if (precision) group.appendChild(precision);
    const status = routeStatusBadge(route.translationStatus);
    if (status) group.appendChild(status);
    actions.appendChild(group);
  }

  function yieldToBrowser() {
    // Unlike requestAnimationFrame, this also completes in a background tab.
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  function makeResultPager(page, pages, navigate, position) {
    const nav = document.createElement('nav');
    nav.className = 'suite-actions story-pagination-v1';
    nav.setAttribute('aria-label', `剧情结果分页（${position}）`);
    const addButton = (action, label, target, disabled) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'suite-button';
      button.dataset.storyPageAction = action;
      button.textContent = label;
      button.disabled = disabled;
      button.addEventListener('click', () => navigate(target));
      nav.appendChild(button);
    };
    addButton('first', '首页', 0, page === 0);
    addButton('previous', '上一页', page - 1, page === 0);
    const label = document.createElement('label');
    label.appendChild(document.createTextNode('第 '));
    const input = document.createElement('input');
    input.type = 'number';
    input.className = 'suite-input';
    input.style.width = '5em';
    input.min = '1';
    input.max = String(pages);
    input.step = '1';
    input.value = String(page + 1);
    input.setAttribute('aria-label', '页码');
    input.dataset.storyPageInput = '';
    label.append(input, document.createTextNode(` / ${pages.toLocaleString()} 页`));
    nav.appendChild(label);
    const jump = document.createElement('button');
    jump.type = 'button';
    jump.className = 'suite-button';
    jump.textContent = '跳转';
    jump.dataset.storyPageAction = 'jump';
    const jumpToInput = () => {
      const value = Number(input.value);
      if (!Number.isInteger(value) || value < 1 || value > pages) {
        input.setCustomValidity(`请输入 1 至 ${pages} 的整数页码。`);
        input.reportValidity();
        return;
      }
      input.setCustomValidity('');
      navigate(value - 1);
    };
    input.addEventListener('input', () => input.setCustomValidity(''));
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') { event.preventDefault(); jumpToInput(); }
    });
    jump.addEventListener('click', jumpToInput);
    nav.appendChild(jump);
    addButton('next', '下一页', page + 1, page === pages - 1);
    addButton('last', '末页', pages - 1, page === pages - 1);
    return nav;
  }

  async function renderResults(grouped, types, showSpoiler, totalMatches, serial = searchSerial, requestedPage = 0) {
    if (serial !== searchSerial) return;
    const token = ++renderSerial;
    const isCurrent = () => serial === searchSerial && token === renderSerial;
    if (!isCurrent()) return;
    const pages = Math.max(1, Math.ceil(totalMatches / RESULTS_PAGE_SIZE));
    const page = Math.max(0, Math.min(pages - 1, Math.trunc(requestedPage) || 0));
    const start = page * RESULTS_PAGE_SIZE;
    const end = Math.min(start + RESULTS_PAGE_SIZE, totalMatches);
    const navigate = async (nextPage) => {
      if (!isCurrent() || nextPage === page) return;
      const controls = [...nodes.storyResultsBody.querySelectorAll('.story-pagination-v1 button, .story-pagination-v1 input')];
      const disabledBefore = controls.map((control) => control.disabled);
      controls.forEach((control) => { control.disabled = true; });
      nodes.storyResultsBody.setAttribute('aria-busy', 'true');
      try {
        await renderResults(grouped, types, showSpoiler, totalMatches, serial, nextPage);
        if (serial === searchSerial) {
          Tools.scrollToTargetV7(nodes.storyResults);
          nodes.storyResultsBody.querySelector('.story-page-summary-v1')?.focus({ preventScroll: true });
        }
      } catch (error) {
        if (serial !== searchSerial) return;
        // Keep the previous page usable when an asynchronous renderer fails.
        renderSerial = token;
        controls.forEach((control, index) => { control.disabled = disabledBefore[index]; });
        nodes.storyResultsBody.removeAttribute('aria-busy');
        Tools.setStatus(nodes.storyStatus, `翻页失败：${Tools.escapeHtml(error.message || error)}`, 'error');
      }
    };
    const wrapper = document.createElement('div');
    let offset = 0;
    let sliceStarted = performance.now();
    for (const storyType of types) {
      const rows = grouped.get(storyType) || [];
      const localStart = Math.max(0, start - offset);
      const localEnd = Math.min(rows.length, end - offset);
      offset += rows.length;
      if (localStart >= localEnd) continue;
      const group = document.createElement('section');
      group.className = 'suite-result-group';
      const heading = document.createElement('h3');
      heading.textContent = `${categoryLabel(storyType)}（${rows.length.toLocaleString()} 条）`;
      group.appendChild(heading);
      const list = document.createElement('div');
      list.className = 'story-result-list-v7';

      for (let index = localStart; index < localEnd; index += 1) {
        if (!isCurrent()) return;
        const tagged = rows[index];
        const row = tagged.row;
        const rowIndex = tagged.rowIndex;
        const titleInfo = localizeTitle(storyType, row?.[0]);
        const addition = tagged.addition;
        const routeLinks = addition ? confirmedChapter(addition.scenario) : RouteBridge?.links(categoryMeta(storyType)?.slug, rowIndex) || null;
        const sourceHref = addition ? null : storyLink(storyType, row, titleInfo.display, titleInfo.original, tagged.sourceHref);
        const item = document.createElement('article');
        item.className = 'story-row-v7';
        // Original category + rowIndex, never the page-relative index.
        item.dataset.storyCategory = storyType;
        if (addition) item.dataset.storySupplementId = addition.id;
        else item.dataset.storyRowIndex = String(rowIndex);
        const title = document.createElement('div');
        title.className = `story-title-v7${titleInfo.translated ? '' : ' story-untranslated-v7'}`;
        const href = routeLinks?.reader || sourceHref;
        const link = document.createElement(href ? 'a' : 'span');
        if (href) { link.href = href; link.target = '_blank'; link.rel = 'noopener noreferrer'; }
        link.textContent = addition ? `${titleInfo.display}（${addition.caption}）` : titleInfo.display;
        title.appendChild(link);
        if (titleInfo.original) {
          const original = document.createElement('small');
          original.className = 'story-title-original-v7';
          original.textContent = titleInfo.original;
          title.appendChild(original);
        }
        const actions = document.createElement('div');
        actions.className = 'story-route-actions-v1';
        if (routeLinks?.reader) {
          if (routeLinks.variants?.length > 1) {
            for (const variant of routeLinks.variants) {
              appendRouteTarget(actions, variant, variant.label);
            }
          } else {
            appendRouteTarget(actions, routeLinks, '');
          }
        }
        // Non-scenario catalogues (for example Memoria) have no auditable Reader/ADV target,
        // but their original source must remain reachable.
        if (sourceHref && sourceHref !== routeLinks?.reader) {
          actions.appendChild(routeAnchor('来源', sourceHref, 'source', '打开原始资料来源'));
        }
        if (actions.childElementCount) title.appendChild(actions);
        if (addition && !routeLinks) {
          const note = document.createElement('small');
          note.textContent = addition.summaryZh;
          title.appendChild(note);
        }
        const cast = await renderCast(row?.[1]);
        if (!isCurrent()) return;
        item.append(title, cast);
        if (showSpoiler) {
          const summary = document.createElement('div');
          summary.className = 'story-summary-v7';
          summary.textContent = (addition?.scenario && addition.summaryZh) || textFromMarkup(row?.[2]) || '—';
          item.appendChild(summary);
        }
        list.appendChild(item);
        if (performance.now() - sliceStarted >= RENDER_BUDGET_MS) {
          await yieldToBrowser();
          if (!isCurrent()) return;
          sliceStarted = performance.now();
        }
      }
      group.appendChild(list);
      wrapper.appendChild(group);
    }

    if (!isCurrent()) return;
    const summary = document.createElement('div');
    summary.className = 'suite-status story-page-summary-v1';
    summary.tabIndex = -1;
    summary.setAttribute('aria-live', 'polite');
    summary.dataset.kind = 'success';
    summary.textContent = totalMatches > RESULTS_PAGE_SIZE
      ? `找到 ${totalMatches.toLocaleString()} 条；本页显示第 ${(start + 1).toLocaleString()}–${end.toLocaleString()} 条，第 ${page + 1}/${pages} 页。全部结果均可翻页查看。`
      : `找到 ${totalMatches.toLocaleString()} 条。`;
    const children = [summary];
    if (pages > 1) children.push(makeResultPager(page, pages, navigate, '顶部'));
    children.push(wrapper);
    if (pages > 1) children.push(makeResultPager(page, pages, navigate, '底部'));
    nodes.storyResultsBody.replaceChildren(...children);
    nodes.storyResultsBody.dataset.resultTotal = String(totalMatches);
    nodes.storyResultsBody.dataset.resultPage = String(page + 1);
    nodes.storyResultsBody.removeAttribute('aria-busy');
    if (!wrapper.childElementCount) {
      const empty = document.createElement('div');
      empty.className = 'suite-notice';
      empty.textContent = '没有符合当前条件的故事。';
      nodes.storyResultsBody.appendChild(empty);
    }
  }

  async function searchStories() {
    const types = selectedTypes();
    const selected = Tools.selectedEntries(nodes.storyCharacterGrid, catalog);
    const keyword = nodes.storyKeyword.value.replace(/　/g, ' ').trim().replace(/\s+/g, ' ');
    if (!types.length) return Tools.setStatus(nodes.storyStatus, '请至少选择一种故事类型。', 'error');
    if (!selected.length && !keyword) return Tools.setStatus(nodes.storyStatus, '请选择角色或填写概要关键词。', 'error');

    const serial = ++searchSerial;
    renderSerial += 1;
    delete nodes.storyResultsBody.dataset.resultTotal;
    delete nodes.storyResultsBody.dataset.resultPage;
    nodes.storyResultsBody.setAttribute('aria-busy', 'true');
    const showSpoiler = nodes.storySpoiler.checked || Boolean(keyword);
    if (keyword) nodes.storySpoiler.checked = true;
    saveState();
    nodes.storySearchButton.disabled = true;
    Tools.setStatus(nodes.storyStatus, Tools.loadingMarkup('正在筛选…'));
    nodes.storyResultsBody.innerHTML = `<div class="suite-notice">${Tools.loadingMarkup('正在读取故事数据…')}</div>`;
    Tools.scrollToTargetV7(nodes.storyResults);

    const includeVariants = nodes.storyVariants.checked;
    const families = buildFamilies(selected, includeVariants);
    const keywordTerms = keyword.split(' ').filter(Boolean).map(normalized);
    const logic = selectedLogic();
    try {
      const datasets = await Promise.all(types.map(async (key) => [key, await loadCategory(key)]));
      // Reuse a successful/in-flight initialization, but allow a later search
      // to recover after an earlier network failure instead of caching failure.
      if (RouteBridge) {
        await RouteBridge.initialize(manifest).catch((error) => {
          console.warn('Reader/ADV 路由暂不可用；保留搜索和原始来源。', error);
          return null;
        });
      } else await routeReady;
      if (serial !== searchSerial) return;
      const grouped = new Map();
      let total = 0;
      let filterStarted = performance.now();
      for (const [key, rows] of datasets) {
        const matches = [];
        for (let index = 0; index < rows.length; index += 1) {
          const tagged = rows[index];
          if (rowMatches(tagged.row, families, logic, includeVariants, keywordTerms, tagged.addition)) matches.push(tagged);
          if (index % 128 === 0 && performance.now() - filterStarted >= RENDER_BUDGET_MS) {
            await yieldToBrowser();
            if (serial !== searchSerial) return;
            filterStarted = performance.now();
          }
        }
        grouped.set(key, matches);
        total += matches.length;
      }
      await renderResults(grouped, types, showSpoiler, total, serial);
      if (serial !== searchSerial) return;
      Tools.setStatus(nodes.storyStatus, `搜索完成：${total.toLocaleString()} 条。`, 'success');
      Tools.scrollToTargetV7(nodes.storyResults);
    } catch (error) {
      if (serial !== searchSerial) return;
      nodes.storyResultsBody.removeAttribute('aria-busy');
      console.error(error);
      Tools.setStatus(nodes.storyStatus, `搜索失败：${Tools.escapeHtml(error.message || error)}`, 'error');
      nodes.storyResultsBody.innerHTML = '<div class="suite-notice">数据读取失败，请刷新页面后重试。</div>';
    } finally {
      if (serial === searchSerial) nodes.storySearchButton.disabled = false;
    }
  }

  function bindEvents() {
    nodes.storySelectAll.addEventListener('click', () => {
      nodes.storyTypeOptions.querySelectorAll('input').forEach((input) => { input.checked = true; });
      saveState();
    });
    nodes.storyClearTypes.addEventListener('click', () => {
      nodes.storyTypeOptions.querySelectorAll('input').forEach((input) => { input.checked = false; });
      saveState();
    });
    nodes.storyClearCharacters.addEventListener('click', () => {
      nodes.storyCharacterGrid.querySelectorAll('.suite-character-card').forEach((card) => card.setAttribute('aria-pressed', 'false'));
      updateSelectedSummary();
    });
    nodes.storyCharacterFilter.addEventListener('input', updateCharacterCount);
    nodes.storySearchButton.addEventListener('click', searchStories);
    nodes.storyResetButton.addEventListener('click', resetAll);
    document.querySelectorAll('input[name="storyLogic"], #storySpoiler, #storyVariants').forEach((input) => input.addEventListener('change', saveState));
    nodes.storyTypeOptions.addEventListener('change', saveState);
    nodes.storyKeyword.addEventListener('change', saveState);
    nodes.storyKeyword.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') { event.preventDefault(); searchStories(); }
    });
  }

  async function init() {
    cacheNodes();
    Tools.renderNav('story');
    try {
      [catalog, manifest, localization] = await Promise.all([
        Tools.loadCatalog('./data/story-character-additions.json'),
        Tools.fetchJson(MANIFEST_URL, { cache: 'no-cache' }, 30000),
        Tools.loadLocalizationV7()
      ]);
      if (!manifest?.categories?.length || manifest.totalRows < 10000) throw new Error('故事数据不完整。');
      routeReady = RouteBridge
        ? RouteBridge.initialize(manifest).catch((error) => {
            console.error('Reader/ADV 精确路由不可用；故事搜索继续工作。', error);
            return null;
          })
        : Promise.resolve(null);
      const variants = await Tools.fetchJson(VARIANT_URL, { cache: 'no-cache' }, 30000);
      variantFamilies = new Map(Object.entries(variants?.families || {}));
      renderStoryTypes();
      renderCharacters();
      bindEvents();
      restoreState();
      Tools.setStatus(nodes.storyStatus, '请选择角色或填写关键词。');
    } catch (error) {
      console.error(error);
      Tools.setStatus(nodes.storyStatus, `初始化失败：${Tools.escapeHtml(error.message || error)}`, 'error');
      nodes.storySearchButton.disabled = true;
    }
  }

  function initWithLoading(){
    const done=window.CallLoading?.hold('page-data') || (()=>{});
    Promise.resolve().then(init).catch(error=>{
      console.error(error);window.CallLoading?.fail('page-data');
    }).finally(done);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initWithLoading, { once: true });
  else initWithLoading();
})(window);
