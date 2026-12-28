/**
 * Full-page editorial storefront sections:
 * - Section 3: Full Catalogue & Filter Grid (live canvas thumbnails, quick add, inspect on rail)
 * - Section 4: Craft, Materials, Care & Interactive Size Guide
 * - Section 5: Field Notes (DB-backed Customer Reviews with submit form)
 * - Section 6: The Planting Ledger Newsletter & Full Footer
 */
import { api } from './api.js?v=10';
import { getLang, localizeCategory, localizeProduct, t, toggleLang } from './i18n.js?v=10';
import { getTheme, toggleTheme } from './theme.js';

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const SIZE_TABLES = {
  tops: {
    headers: ['Size', 'Chest (cm)', 'Length (cm)', 'Sleeve (cm)'],
    headersVi: ['Cỡ', 'Ngực (cm)', 'Dài áo (cm)', 'Tay áo (cm)'],
    rows: [
      ['XS', '104', '69', '59'],
      ['S', '110', '71', '61'],
      ['M', '116', '73', '63'],
      ['L', '122', '75', '65'],
      ['XL', '128', '77', '67'],
    ],
  },
  trousers: {
    headers: ['Size', 'Waist (cm)', 'Hip (cm)', 'Inseam (cm)'],
    headersVi: ['Cỡ', 'Eo (cm)', 'Mông (cm)', 'Dài ống trong (cm)'],
    rows: [
      ['30 / XS', '76', '104', '76'],
      ['32 / S', '81', '109', '77'],
      ['34 / M', '86', '114', '78'],
      ['36 / L', '91', '119', '79'],
      ['38–40 / XL', '97–102', '124–129', '80'],
    ],
  },
};

export function createEditorialSections({
  getProducts,
  getPick,
  setPick,
  paintThumb,
  onQuickAdd,
  onInspectOnRail,
  onOpenDrawer,
  onReviewPosted,
  toast,
}) {
  const catEl = document.querySelector('#catalogue');
  const craftEl = document.querySelector('#craft');
  const notesEl = document.querySelector('#notes');
  const footerEl = document.querySelector('#footer');

  const st = {
    category: 'All',
    search: '',
    sort: 'featured',
    sizeTab: 'tops',
    reviews: [],
    avgRating: 0,
    totalReviews: 0,
    reviewFilter: '',
    reviewFormOpen: false,
  };

  function renderCatalogue() {
    const rawProducts = getProducts();
    const categories = ['All', ...new Set(rawProducts.map((p) => p.cat))];

    const filtered = rawProducts
      .map((p, idx) => ({ raw: p, loc: localizeProduct(p), idx }))
      .filter(({ raw, loc }) => {
        if (st.category !== 'All' && raw.cat !== st.category) return false;
        if (st.search.trim()) {
          const q = st.search.trim().toLowerCase();
          const hay = `${raw.n} ${loc.n} ${raw.cat} ${loc.cat} ${raw.s} ${loc.s} ${raw.k} ${loc.k}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

    if (st.sort === 'price_asc') filtered.sort((a, b) => a.raw.p - b.raw.p);
    else if (st.sort === 'price_desc') filtered.sort((a, b) => b.raw.p - a.raw.p);
    else if (st.sort === 'stock_desc') {
      const sum = (o) => Object.values(o.stock).reduce((acc, v) => acc + v, 0);
      filtered.sort((a, b) => sum(b.raw) - sum(a.raw));
    }

    catEl.innerHTML = `
      <div class="ed-inner">
        <div class="ed-head">
          <div>
            <p class="cap ed-kicker">${esc(t('catKicker', rawProducts.length))}</p>
            <h2 class="ed-title">${esc(t('catTitle'))}</h2>
          </div>
          <p class="ed-lead">${esc(t('catSubtitle'))}</p>
        </div>

        <div class="cat-toolbar">
          <div class="cat-tabs" role="tablist">
            ${categories
              .map(
                (c) =>
                  `<button type="button" class="cap cat-tab ${st.category === c ? 'on' : ''}" data-cat="${esc(c)}">${esc(localizeCategory(c))}</button>`
              )
              .join('')}
          </div>
          <div class="cat-controls">
            <input type="search" id="catSearch" class="cat-search" placeholder="${esc(t('searchPlaceholder'))}" value="${esc(st.search)}">
            <select id="catSort" class="cat-sort cap" aria-label="Sort">
              <option value="featured" ${st.sort === 'featured' ? 'selected' : ''}>${esc(t('sortFeatured'))}</option>
              <option value="price_asc" ${st.sort === 'price_asc' ? 'selected' : ''}>${esc(t('sortPriceAsc'))}</option>
              <option value="price_desc" ${st.sort === 'price_desc' ? 'selected' : ''}>${esc(t('sortPriceDesc'))}</option>
              <option value="stock_desc" ${st.sort === 'stock_desc' ? 'selected' : ''}>${esc(t('sortStockDesc'))}</option>
            </select>
          </div>
        </div>

        <p class="cap" style="color:var(--ink-muted)">${esc(t('showingCount', filtered.length, rawProducts.length))}</p>

        ${
          filtered.length
            ? `<div class="cat-grid">
                ${filtered
                  .map(({ raw, loc, idx }) => {
                    const pIdx = getPick(idx);
                    const sz = raw.z[pIdx] || raw.z[0];
                    const stock = raw.stock[sz] ?? 0;
                    const stockText = stock <= 0 ? t('soldOut') : stock <= 3 ? t('onlyLeft', stock) : t('inStock', stock);
                    return `
                      <article class="cat-card" data-idx="${idx}">
                        <div class="cat-visual" data-inspect="${idx}" title="${esc(t('inspectOnRail'))}">
                          <span class="cap cat-tag">${esc(loc.cat)}</span>
                          <span class="cap cat-stock ${stock <= 3 ? 'low' : ''}">${esc(stockText)}</span>
                          <div class="thumb-slot" data-thumb="${idx}"></div>
                        </div>
                        <div class="cat-card-head">
                          <h3>${esc(loc.n)}</h3>
                          <span class="c-price">€${raw.p}</span>
                        </div>
                        ${raw.review_count > 0 ? `<button type="button" class="cap rating-btn" data-jump-rev="${raw.id}" style="align-self:flex-start;font-size:10px">${esc(t('ratingLink', raw.avg_rating, raw.review_count))}</button>` : ''}
                        <p class="c-desc">${esc(loc.s)}</p>
                        <div class="sizes" data-sizes="${idx}">
                          ${raw.z
                            .map((z, k) => {
                              const q = raw.stock[z] ?? 0;
                              return `<button type="button" data-k="${k}" aria-pressed="${pIdx === k}" class="${q <= 0 ? 'oos' : ''}" ${q <= 0 ? 'disabled' : ''}>${esc(z)}</button>`;
                            })
                            .join('')}
                        </div>
                        <div class="cat-actions">
                          <button type="button" class="btn quick-add-btn" data-add="${idx}" ${stock <= 0 ? 'disabled' : ''}>${esc(t('quickAdd'))}</button>
                          <button type="button" class="btn line inspect-btn" data-inspect="${idx}">${esc(t('inspectOnRail'))}</button>
                        </div>
                      </article>
                    `;
                  })
                  .join('')}
              </div>`
            : `<div class="d-empty">
                <p>${esc(t('noResults'))}</p>
                <button type="button" class="btn line d-btn-sm" id="resetCatBtn">${esc(t('resetFilters'))}</button>
              </div>`
        }
      </div>
    `;

    // Paint live sprite thumbnails onto each card
    catEl.querySelectorAll('.thumb-slot').forEach((slotEl) => {
      const idx = Number(slotEl.dataset.thumb);
      const canvas = paintThumb(idx, 196);
      if (canvas) slotEl.appendChild(canvas);
    });

    // Events
    catEl.querySelectorAll('.cat-tab').forEach((b) => {
      b.onclick = () => {
        st.category = b.dataset.cat;
        renderCatalogue();
      };
    });

    const searchInput = catEl.querySelector('#catSearch');
    if (searchInput) {
      searchInput.oninput = (e) => {
        st.search = e.target.value;
        const pos = e.target.selectionStart;
        renderCatalogue();
        const fresh = catEl.querySelector('#catSearch');
        if (fresh) {
          fresh.focus();
          fresh.setSelectionRange(pos, pos);
        }
      };
    }
    const sortSel = catEl.querySelector('#catSort');
    if (sortSel) {
      sortSel.onchange = (e) => {
        st.sort = e.target.value;
        renderCatalogue();
      };
    }

    const resetBtn = catEl.querySelector('#resetCatBtn');
    if (resetBtn) {
      resetBtn.onclick = () => {
        st.category = 'All';
        st.search = '';
        st.sort = 'featured';
        renderCatalogue();
      };
    }

    catEl.querySelectorAll('.sizes button').forEach((btn) => {
      btn.onclick = () => {
        const idx = Number(btn.closest('.sizes').dataset.sizes);
        const k = Number(btn.dataset.k);
        setPick(idx, k);
        renderCatalogue();
      };
    });

    catEl.querySelectorAll('[data-inspect]').forEach((el) => {
      el.onclick = () => onInspectOnRail(Number(el.dataset.inspect));
    });

    catEl.querySelectorAll('[data-jump-rev]').forEach((el) => {
      el.onclick = () => jumpToProductReviews(Number(el.dataset.jumpRev));
    });

    catEl.querySelectorAll('[data-add]').forEach((btn) => {
      btn.onclick = async () => {
        const idx = Number(btn.dataset.add);
        btn.disabled = true;
        btn.classList.add('on');
        btn.textContent = t('adding');
        try {
          await onQuickAdd(idx);
          btn.textContent = t('added');
          setTimeout(() => {
            btn.classList.remove('on');
            btn.disabled = false;
            btn.textContent = t('quickAdd');
          }, 900);
        } catch {
          btn.classList.remove('on');
          btn.disabled = false;
          btn.textContent = t('quickAdd');
        }
      };
    });
  }

  function renderCraft() {
    const pillars = t('pillars');
    const care = t('careItems');
    const tbl = SIZE_TABLES[st.sizeTab];
    const headers = getLang() === 'vi' ? tbl.headersVi : tbl.headers;

    craftEl.classList.add('alt');
    craftEl.innerHTML = `
      <div class="ed-inner">
        <div class="ed-head">
          <div>
            <p class="cap ed-kicker">${esc(t('craftKicker'))}</p>
            <h2 class="ed-title">${esc(t('craftTitle'))}</h2>
          </div>
          <p class="ed-lead">${esc(t('craftIntro'))}</p>
        </div>

        <div class="pillars-grid">
          ${pillars
            .map(
              (pl) => `
            <div class="pillar">
              <p class="cap p-code">${esc(pl.code)}</p>
              <h3>${esc(pl.name)}</h3>
              <p>${esc(pl.body)}</p>
            </div>
          `
            )
            .join('')}
        </div>

        <div class="guide-grid" id="sizeGuide">
          <div class="guide-box">
            <div class="guide-head">
              <div>
                <p class="cap ed-kicker">${esc(t('sizeGuideKicker'))}</p>
                <h3>${esc(t('sizeGuideTitle'))}</h3>
              </div>
              <div class="guide-tabs">
                <button type="button" class="cap ${st.sizeTab === 'tops' ? 'on' : ''}" data-stab="tops">${esc(t('sizeTabTops'))}</button>
                <button type="button" class="cap ${st.sizeTab === 'trousers' ? 'on' : ''}" data-stab="trousers">${esc(t('sizeTabTrousers'))}</button>
              </div>
            </div>
            <p style="font-size:14px;line-height:1.55;color:var(--ink-muted)">${esc(t('sizeGuideNote'))}</p>
            <table class="ed-table">
              <thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
              <tbody>
                ${tbl.rows.map((r) => `<tr>${r.map((cell, i) => `<td>${i === 0 ? `<b>${esc(cell)}</b>` : esc(cell)}</td>`).join('')}</tr>`).join('')}
              </tbody>
            </table>
          </div>

          <div class="guide-box">
            <p class="cap ed-kicker">The 2H · STUDIO</p>
            <h3>${esc(t('careTitle'))}</h3>
            <ul class="care-list">
              ${care.map((item) => `<li>${esc(item)}</li>`).join('')}
            </ul>
          </div>
        </div>
      </div>
    `;

    craftEl.querySelectorAll('[data-stab]').forEach((b) => {
      b.onclick = () => {
        st.sizeTab = b.dataset.stab;
        renderCraft();
      };
    });
  }

  async function loadReviews() {
    try {
      const res = await api.getReviews(st.reviewFilter === '' ? null : Number(st.reviewFilter));
      st.reviews = res.reviews || [];
      st.avgRating = res.avg_rating || 0;
      st.totalReviews = res.total_count || 0;
      renderNotes();
    } catch {}
  }

  function renderNotes() {
    const products = getProducts();
    notesEl.innerHTML = `
      <div class="ed-inner">
        <div class="ed-head">
          <div>
            <p class="cap ed-kicker">${esc(t('notesKicker'))}</p>
            <h2 class="ed-title">${esc(t('notesTitle'))}</h2>
          </div>
          <p class="ed-lead">${esc(t('notesAvg', st.avgRating || '5.0', st.totalReviews))}</p>
        </div>

        <div class="notes-bar">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            <select id="reviewFilterSel" class="cat-sort cap" aria-label="Filter reviews by garment">
              <option value="">${esc(t('filterAllGarments'))}</option>
              ${products
                .map((p) => {
                  const loc = localizeProduct(p);
                  return `<option value="${p.id}" ${String(st.reviewFilter) === String(p.id) ? 'selected' : ''}>${esc(loc.n)}</option>`;
                })
                .join('')}
            </select>
          </div>
          <button type="button" class="btn line d-btn-sm" id="toggleReviewFormBtn">${esc(t('writeNoteBtn'))}</button>
        </div>

        ${
          st.reviewFormOpen
            ? `
          <form id="reviewForm" class="review-form-wrap">
            <p class="cap">${esc(t('reviewFormTitle'))}</p>
            <div class="review-form-grid">
              <div class="field">
                <label>${esc(t('reviewGarment'))}</label>
                <select name="product_id" required>
                  ${products.map((p) => `<option value="${p.id}">${esc(localizeProduct(p).n)}</option>`).join('')}
                </select>
              </div>
              <div class="field"><label>${esc(t('reviewName'))}</label><input name="author_name" required placeholder="Lan Pham"></div>
              <div class="field"><label>${esc(t('reviewLoc'))}</label><input name="author_location" placeholder="Da Lat / Hanoi"></div>
              <div class="field">
                <label>${esc(t('reviewRating'))}</label>
                <select name="rating">
                  <option value="5">★★★★★ (5)</option>
                  <option value="4">★★★★☆ (4)</option>
                  <option value="3">★★★☆☆ (3)</option>
                  <option value="2">★★☆☆☆ (2)</option>
                  <option value="1">★☆☆☆☆ (1)</option>
                </select>
              </div>
            </div>
            <div class="field"><label>${esc(t('reviewHeadline'))}</label><input name="title" required placeholder="..."></div>
            <div class="field"><label>${esc(t('reviewBody'))}</label><textarea name="body" rows="3" required minlength="8" placeholder="..."></textarea></div>
            <div><button type="submit" class="btn d-btn-sm">${esc(t('reviewSubmit'))}</button></div>
          </form>
        `
            : ''
        }

        <div class="notes-grid">
          ${st.reviews
            .map((r) => {
              const pObj = products.find((x) => x.id === r.product_id);
              const pName = pObj ? localizeProduct(pObj).n : r.product_name;
              const stars = '★'.repeat(r.rating) + '☆'.repeat(5 - r.rating);
              return `
                <article class="note-card">
                  <div class="note-top">
                    <span class="stars" aria-label="${r.rating} out of 5">${stars}</span>
                    ${r.verified_purchase ? `<span class="badge">${esc(t('verifiedBadge'))}</span>` : ''}
                  </div>
                  <p class="cap" style="color:var(--ink-muted)">${esc(pName)}</p>
                  <h4>${esc(r.title)}</h4>
                  <p>${esc(r.body)}</p>
                  <div class="note-foot cap">
                    <span>${esc(r.author_name)} · ${esc(r.author_location)}</span>
                    <span>${esc(r.created_at.slice(0, 10))}</span>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
      </div>
    `;

    notesEl.querySelector('#reviewFilterSel').onchange = (e) => {
      st.reviewFilter = e.target.value;
      loadReviews();
    };
    notesEl.querySelector('#toggleReviewFormBtn').onclick = () => {
      st.reviewFormOpen = !st.reviewFormOpen;
      renderNotes();
    };
    const form = notesEl.querySelector('#reviewForm');
    if (form) {
      form.onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await api.createReview({
            product_id: Number(fd.get('product_id')),
            author_name: fd.get('author_name'),
            author_location: fd.get('author_location') || '',
            rating: Number(fd.get('rating')),
            title: fd.get('title'),
            body: fd.get('body'),
          });
          st.reviewFormOpen = false;
          toast(t('reviewSuccess'));
          await loadReviews();
          onReviewPosted?.();
        } catch (err) {
          toast(err.message, true);
        }
      };
    }
  }

  function jumpToProductReviews(productId) {
    st.reviewFilter = String(productId);
    loadReviews();
    notesEl.scrollIntoView({ behavior: 'smooth' });
  }

  function renderFooter() {
    const themeLabel = getTheme() === 'dark' ? t('themeLight') : t('themeDark');
    const langLabel = getLang() === 'vi' ? 'English (EN)' : 'Tiếng Việt (VI)';

    footerEl.innerHTML = `
      <div class="ed-inner">
        <div class="news-banner">
          <div>
            <p class="cap ed-kicker">${esc(t('newsKicker'))}</p>
            <h2 class="ed-title" style="font-size:clamp(38px,4.2vw,62px)">${esc(t('newsTitle'))}</h2>
            <p style="font-size:15px;line-height:1.55;color:var(--ink-muted);margin-top:12px;max-width:520px">${esc(t('newsDesc'))}</p>
          </div>
          <form id="newsletterForm" class="news-form">
            <input type="email" id="newsEmail" required placeholder="${esc(t('newsPlaceholder'))}">
            <button type="submit" class="btn">${esc(t('newsBtn'))}</button>
          </form>
        </div>

        <div class="footer-cols">
          <div class="footer-col">
            <div class="logo" style="font-size:34px;margin-bottom:6px">The 2H</div>
            <h4 class="cap">${esc(t('footerAddrTitle'))}</h4>
            <p style="font-size:14px;line-height:1.6;color:var(--ink-muted)">${t('footerAddr')}</p>
          </div>
          <div class="footer-col">
            <h4 class="cap">${esc(t('footerShopTitle'))}</h4>
            <a href="#rail">${esc(t('navShed'))}</a>
            <a href="#looks">${esc(t('navLooks'))}</a>
            <a href="#catalogue">${esc(t('navCatalogue'))}</a>
            <a href="#craft">${esc(t('navCraft'))}</a>
            <a href="#notes">${esc(t('navNotes'))}</a>
          </div>
          <div class="footer-col">
            <h4 class="cap">${esc(t('footerCareTitle'))}</h4>
            <button type="button" data-f-open="tote">${esc(t('navYourTote'))}</button>
            <button type="button" data-f-open="track">${esc(t('navTrack'))}</button>
            <button type="button" data-f-open="account">${esc(t('navAccount'))}</button>
            <a href="#sizeGuide">${esc(t('sizeGuideTitle'))}</a>
            <a href="/admin">${esc(t('navAdmin'))}</a>
          </div>
          <div class="footer-col">
            <h4 class="cap">${esc(t('dShipping'))}</h4>
            <p style="font-size:13.5px;line-height:1.55;color:var(--ink-muted)">${esc(t('footerShipping'))}</p>
            <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
              <button type="button" class="pill-toggle cap" id="footThemeBtn"><span class="swatch"></span>${esc(themeLabel)}</button>
              <button type="button" class="pill-toggle cap" id="footLangBtn">${esc(langLabel)}</button>
            </div>
          </div>
        </div>

        <div class="footer-bottom cap">
          <span>${esc(t('footerRight'))}</span>
          <span>PLANTING OUT, 2027 · THE 2H STUDIO</span>
        </div>
      </div>
    `;

    footerEl.querySelector('#newsletterForm').onsubmit = async (e) => {
      e.preventDefault();
      const input = footerEl.querySelector('#newsEmail');
      try {
        const res = await api.subscribeNewsletter(input.value.trim(), getLang());
        toast(res.already ? t('newsAlready') : t('newsThanks'));
        input.value = '';
      } catch (err) {
        toast(err.message, true);
      }
    };

    footerEl.querySelectorAll('[data-f-open]').forEach((b) => {
      b.onclick = () => onOpenDrawer(b.dataset.fOpen);
    });
    footerEl.querySelector('#footThemeBtn').onclick = () => toggleTheme();
    footerEl.querySelector('#footLangBtn').onclick = () => toggleLang();
  }

  function renderAll() {
    renderCatalogue();
    renderCraft();
    renderNotes();
    renderFooter();
  }

  return {
    renderAll,
    renderCatalogue,
    renderCraft,
    renderNotes,
    renderFooter,
    loadReviews,
    jumpToProductReviews,
  };
}
